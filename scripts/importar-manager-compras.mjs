import 'dotenv/config';
import path from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import * as XLSX from 'xlsx';
import { leerExport } from './manager/export.mjs';

const { values: opciones } = parseArgs({
	options: {
		export: { type: 'string' },
		reload: { type: 'string' },
		revision: { type: 'string' },
		aplicar: { type: 'boolean', default: false }
	}
});

if (!opciones.export) {
	console.error(
		'Uso: node scripts/importar-manager-compras.mjs --export <carpeta> [--reload <reload.sql>] [--revision revision.xlsx] [--aplicar]'
	);
	process.exit(1);
}

const DIAS_COINCIDENCIA = 5;
const HOY = new Date().toISOString().slice(0, 10);

const numero = (valor) => (valor ? Number(valor) : 0);
const redondear = (valor) => Math.round(valor * 100) / 100;
const digitos = (valor) => (valor ?? '').replace(/\D/g, '');
const limpiar = (valor) => (valor ?? '').replace(/\s+/g, ' ').trim();
const fechaArgentina = (valor) => new Date(`${valor.slice(0, 10)}T12:00:00-03:00`);

function normalizarNombre(valor) {
	return limpiar(valor)
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toUpperCase()
		.replace(
			/\b(S\.?\s?A\.?\s?S\.?|S\.?\s?R\.?\s?L\.?|S\.?\s?A\.?|SOCIEDAD ANONIMA|HNOS|HERMANOS)\b/g,
			''
		)
		.replace(/[^A-Z0-9]/g, '');
}

const DEBITOS = new Set(['FC', 'ND', 'OD', 'OM', 'LQ', 'TK']);
const CREDITOS = new Set(['NC', 'OR']);

function tipoCompra(transaccion, letra, credito) {
	const l = ['A', 'B', 'C', 'M'].includes(letra) ? letra : 'A';
	if (credito) return { A: 'NCA', B: 'NCB', C: 'NCC', M: 'NCA' }[l];
	if (transaccion === 'FC') return { A: 'FA', B: 'FB', C: 'FC', M: 'FM' }[l];
	if (transaccion === 'ND') return { A: 'NDA', B: 'NDB', C: 'NDC', M: 'NDA' }[l];
	if (transaccion === 'TK') return 'TK';
	return 'OTRO';
}

const MEDIOS = {
	1: 'efectivo',
	10: 'efectivo',
	11: 'efectivo',
	19: 'efectivo',
	2: 'cheque_tercero',
	15: 'cheque_tercero'
};

function montosComprobante(c, total) {
	const gravado = numero(c?.subtotal_gravado);
	const iva = numero(c?.iva_ri) + numero(c?.iva_rni) + numero(c?.iva_servicios);
	const alicuota = gravado ? iva / gravado : 0;
	const campoIva =
		Math.abs(alicuota - 0.105) < 0.01
			? 'iva_105'
			: Math.abs(alicuota - 0.27) < 0.01
				? 'iva_27'
				: 'iva_21';
	let montos = {
		neto_gravado: gravado,
		iva_21: 0,
		iva_105: 0,
		iva_27: 0,
		exento: numero(c?.subtotal_exento),
		percepcion_iva: numero(c?.perc_iva),
		percepcion_iibb: numero(c?.perc_ing_brutos),
		otros_impuestos: numero(c?.imp_internos) + numero(c?.imp_itc)
	};
	montos[campoIva] = iva;
	const suma = Object.values(montos).reduce((s, v) => s + v, 0);
	if (suma > 0 && Math.abs(suma - total) / total > 0.01) {
		const factor = total / suma;
		montos = Object.fromEntries(Object.entries(montos).map(([k, v]) => [k, v * factor]));
	}
	montos = Object.fromEntries(
		Object.entries(montos).map(([k, v]) => [k, redondear(Math.max(v, 0))])
	);
	const diferencia = redondear(total - Object.values(montos).reduce((s, v) => s + v, 0));
	if (diferencia > 0) montos.otros_impuestos = redondear(montos.otros_impuestos + diferencia);
	else if (diferencia < 0) {
		const campo = Object.entries(montos).sort((a, b) => b[1] - a[1])[0][0];
		montos[campo] = redondear(montos[campo] + diferencia);
	}
	return montos;
}

async function datosSistema(pool) {
	const [proveedores, comprobantes, ordenes, regimenes, numeros, imputaciones] = await Promise.all([
		pool.query(
			`select p.id, p.codigo, c.cuit, c.razon_social from proveedores p join contactos c on c.id = p.contacto_id`
		),
		pool.query(
			`select id, origen_externo, proveedor_id, tipo, punto_venta, numero, total, pagado_previo, anulado
			 from comprobantes_compra`
		),
		pool.query(
			`select id, origen_externo, numero, proveedor_id, total, anulado, fecha::date::text fecha from ordenes_pago`
		),
		pool.query(`select codigo from regimenes_retencion`),
		pool.query(`select certificado from orden_pago_medios where certificado is not null`),
		pool.query(`
			select i.orden_pago_id, i.comprobante_id, i.importe from orden_pago_imputaciones i
			join ordenes_pago o on o.id = i.orden_pago_id
			where not o.anulado and o.origen_externo is null`)
	]);
	return {
		proveedores: proveedores.rows,
		comprobantes: comprobantes.rows,
		ordenes: ordenes.rows,
		imputaciones: imputaciones.rows,
		regimenes: new Set(regimenes.rows.map((r) => r.codigo)),
		certificados: new Set(numeros.rows.map((r) => Number(r.certificado)))
	};
}

function armarPlan(tabla, sistema) {
	const avisos = [];
	const porCuit = new Map();
	const porCodigo = new Map();
	const porNombre = new Map();
	for (const p of sistema.proveedores) {
		const cuit = digitos(p.cuit);
		if (cuit.length === 11 && !porCuit.has(cuit)) porCuit.set(cuit, p.id);
		if (p.codigo) porCodigo.set(p.codigo, p.id);
		const nombre = normalizarNombre(p.razon_social);
		porNombre.set(nombre, porNombre.has(nombre) ? null : p.id);
	}
	const proveedorDe = new Map();
	for (const a of tabla('comp_acreedores')) {
		const cuit = digitos(a.cuit);
		const id =
			(cuit.length === 11 ? porCuit.get(cuit) : undefined) ??
			porCodigo.get(a.cod_acreedor) ??
			porNombre.get(normalizarNombre(a.razon_social)) ??
			null;
		proveedorDe.set(a.cod_acreedor, id);
	}

	const existentesOrigen = new Set(
		[...sistema.comprobantes, ...sistema.ordenes].map((r) => r.origen_externo).filter(Boolean)
	);
	const comprobanteExistente = new Map(
		sistema.comprobantes.filter((c) => c.origen_externo).map((c) => [c.origen_externo, c.id])
	);
	const ordenExistente = new Map(
		sistema.ordenes.filter((o) => o.origen_externo).map((o) => [o.origen_externo, o.id])
	);
	const claveDe = (c) => `${c.proveedor_id}|${c.tipo}|${c.punto_venta || 0}|${c.numero}`;
	const vigentes = sistema.comprobantes.filter((c) => !c.anulado && c.numero !== null);
	const clavesUsadas = new Set(vigentes.map(claveDe));
	const cargadosAMano = new Map(
		vigentes.filter((c) => !c.origen_externo).map((c) => [claveDe(c), c])
	);
	const ordenesAMano = sistema.ordenes.filter((o) => !o.origen_externo && !o.anulado);
	const adoptados = [];
	const numerosOrden = new Set(sistema.ordenes.map((o) => Number(o.numero)));

	const fichas = new Map(tabla('comp_cpbtes_acreedores').map((c) => [c.nro_transaccion, c]));
	const vencimientos = new Map();
	for (const cuota of tabla('comp_cuotas_cpbte_acreedor')) {
		const fecha = cuota.vencimiento.slice(0, 10);
		if (fecha > (vencimientos.get(cuota.nro_transaccion) ?? '')) {
			vencimientos.set(cuota.nro_transaccion, fecha);
		}
	}

	const sinProveedor = new Map();
	const anotarSinProveedor = (codigo, importe) =>
		sinProveedor.set(codigo, redondear((sinProveedor.get(codigo) ?? 0) + importe));

	const comprobantes = [];
	const comprobantePorTransaccion = new Map();
	const agregarComprobante = (m, ficha, total, credito, contado) => {
		const origen = `manager:cpbte:${m.nro_transaccion}`;
		if (comprobantePorTransaccion.has(m.nro_transaccion)) return;
		const proveedor_id = proveedorDe.get(m.acreedor);
		if (!proveedor_id) {
			anotarSinProveedor(m.acreedor, credito ? -total : total);
			return;
		}
		const tipo = tipoCompra(m.transaccion, m.tipocomprobante, credito);
		const punto_venta = Number.parseInt(m.ptoventa, 10) || null;
		let nro = Number.parseInt(m.nro, 10) || null;
		const clave = claveDe({ proveedor_id, tipo, punto_venta, numero: nro });
		const aMano = existentesOrigen.has(origen) ? null : (cargadosAMano.get(clave) ?? null);
		if (aMano) {
			cargadosAMano.delete(clave);
			adoptados.push({ tabla: 'comprobantes_compra', id: aMano.id, origen });
			avisos.push(
				`${m.transaccion} ${limpiar(m.ptoventa)}-${limpiar(m.nro)}: ya estaba cargado a mano, se usa ese${
					Math.abs(Number(aMano.total) - total) >= 0.02
						? ` (Manager ${total}, sistema ${aMano.total}: revisar)`
						: ''
				}`
			);
			total = redondear(Number(aMano.total));
		} else if (!existentesOrigen.has(origen) && nro !== null && clavesUsadas.has(clave)) nro = null;
		clavesUsadas.add(clave);
		const vencimiento = vencimientos.get(m.nro_transaccion) ?? null;
		const comprobante = {
			origen,
			existente: comprobanteExistente.get(origen) ?? aMano?.id ?? null,
			proveedor_id,
			tipo,
			credito,
			punto_venta,
			numero: nro,
			fecha: m.fecha.slice(0, 10),
			vencimiento: contado || vencimiento === m.fecha.slice(0, 10) ? null : vencimiento,
			total,
			pagado_previo: aMano ? Number(aMano.pagado_previo) : contado ? total : 0,
			imputado: 0,
			montos: montosComprobante(ficha, total),
			descripcion: `Manager: ${m.transaccion} ${m.tipocomprobante} ${limpiar(m.ptoventa)}-${limpiar(m.nro)}${contado ? ' · contado' : ''}${limpiar(ficha?.detalle) ? ` · ${limpiar(ficha.detalle)}` : ''}`
		};
		comprobantes.push(comprobante);
		comprobantePorTransaccion.set(m.nro_transaccion, comprobante);
	};

	const ordenesManager = new Map(tabla('comp_ordenes_pago').map((o) => [o.nro_orden_pago, o]));
	const movimientosOrden = [];
	for (const m of tabla('comp_cuentas_corrientes')) {
		const importe = redondear(numero(m.importe));
		if (m.transaccion === 'OP') {
			if (m.tipodepago === 'CC') movimientosOrden.push({ m, importe });
			continue;
		}
		if (!importe) continue;
		const credito = CREDITOS.has(m.transaccion) || importe < 0;
		if (!DEBITOS.has(m.transaccion) && !CREDITOS.has(m.transaccion)) {
			avisos.push(`Movimiento ${m.transaccion} ${m.nro_transaccion} desconocido, no se importa`);
			continue;
		}
		agregarComprobante(
			m,
			fichas.get(m.nro_transaccion),
			Math.abs(importe),
			credito,
			m.tipodepago === 'CTDO'
		);
	}

	const conceptos = new Map(
		tabla('comp_tipos_retenciones_conceptos')
			.filter((c) => c.cod_tipo_retencion === '1')
			.map((c) => [c.cod_concepto, c])
	);
	const retenciones = new Map(tabla('comp_retenciones').map((r) => [r.nro_transaccion, r]));
	const formas = new Map(
		tabla('comp_formas_pago').map((f) => [f.cod_forma_pago, limpiar(f.descripcion)])
	);
	const mediosManager = new Map();
	for (const f of tabla('comp_formas_pago_orden')) {
		const lista = mediosManager.get(f.nro_orden_pago) ?? [];
		lista.push(f);
		mediosManager.set(f.nro_orden_pago, lista);
	}
	const bancos = new Map(tabla('banc_bancos').map((b) => [b.cod_banco, limpiar(b.descripcion)]));
	const chequesPropios = new Map();
	for (const c of tabla('banc_cheques_propios')) {
		if (!c.nro_orden_pago || c.fecha_anulacion) continue;
		const lista = chequesPropios.get(c.nro_orden_pago) ?? [];
		lista.push(c);
		chequesPropios.set(c.nro_orden_pago, lista);
	}
	const chequesTerceros = new Map();
	for (const c of tabla('banc_cheques_terceros')) {
		if (!c.nro_orden_pago) continue;
		const lista = chequesTerceros.get(c.nro_orden_pago) ?? [];
		lista.push(c);
		chequesTerceros.set(c.nro_orden_pago, lista);
	}
	const imputacionesManager = new Map();
	for (const p of tabla('comp_cpbtes_pagados_orden')) {
		const lista = imputacionesManager.get(p.nro_orden_pago) ?? [];
		lista.push(p);
		imputacionesManager.set(p.nro_orden_pago, lista);
	}

	const ordenes = [];
	const ordenPorNumero = new Map();
	const certificados = new Set(sistema.certificados);
	const estadisticas = {
		mediosAjustados: 0,
		retencionesSinCertificado: 0,
		imputacionesRecortadas: 0
	};
	movimientosOrden.sort((a, b) => a.m.fecha.localeCompare(b.m.fecha));
	for (const { m, importe } of movimientosOrden) {
		const total = redondear(-importe);
		if (total <= 0) {
			if (Math.abs(total) >= 0.02) {
				avisos.push(
					`OP ${m.nro_transaccion}: importe ${-total} positivo en la cuenta, no se importa`
				);
			}
			continue;
		}
		const o = ordenesManager.get(m.nro_transaccion);
		const proveedor_id = proveedorDe.get(m.acreedor);
		if (!proveedor_id) {
			anotarSinProveedor(m.acreedor, -total);
			continue;
		}
		const origen = `manager:op:${m.nro_transaccion}`;
		let nroOrden = Number(o?.nro_cpbte_op) || Number(m.nro) || null;
		const fechaOrden = m.fecha.slice(0, 10);
		const manual = ordenExistente.has(origen)
			? -1
			: ordenesAMano.findIndex(
					(x) =>
						x.proveedor_id === proveedor_id &&
						Math.abs(Number(x.total) - total) < 0.02 &&
						Math.abs(new Date(x.fecha) - new Date(fechaOrden)) <= DIAS_COINCIDENCIA * 86_400_000
				);
		const ordenAMano = manual >= 0 ? ordenesAMano.splice(manual, 1)[0] : null;
		if (ordenAMano) {
			adoptados.push({ tabla: 'ordenes_pago', id: ordenAMano.id, origen });
			avisos.push(
				`OP ${m.nro_transaccion}: ya estaba cargada a mano (OP ${ordenAMano.numero}), se usa esa`
			);
			nroOrden = Number(ordenAMano.numero);
		} else if (!ordenExistente.has(origen)) {
			if (!nroOrden || numerosOrden.has(nroOrden)) {
				const nuevo = 900000 + Number(m.nro_transaccion);
				avisos.push(`OP ${m.nro_transaccion}: el número ${nroOrden} se repite, se usa ${nuevo}`);
				nroOrden = nuevo;
			}
			numerosOrden.add(nroOrden);
		}

		const retencion = retenciones.get(m.nro_transaccion);
		const siap = retencion ? (conceptos.get(retencion.cod_concepto)?.cod_siap ?? null) : null;
		const regimen = siap;
		const base = retencion ? redondear(numero(retencion.importe_base)) : 0;
		const medios = [];
		const propios = chequesPropios.get(m.nro_transaccion) ?? [];
		const terceros = chequesTerceros.get(m.nro_transaccion) ?? [];
		for (const f of mediosManager.get(m.nro_transaccion) ?? []) {
			const valor = redondear(numero(f.importe));
			if (valor <= 0) continue;
			const forma = formas.get(f.cod_forma_pago) ?? f.cod_forma_pago;
			if (f.cod_forma_pago === 'F1') {
				let certificado = Number(retencion?.nro_cpbte) || null;
				if (certificado && certificados.has(certificado)) certificado = null;
				if (certificado) certificados.add(certificado);
				else estadisticas.retencionesSinCertificado++;
				medios.push({
					tipo: 'retencion',
					importe: valor,
					regimen,
					base_imponible: base || null,
					certificado,
					detalle: 'Retención de Ganancias'
				});
				continue;
			}
			const tipo = MEDIOS[f.cod_forma_pago] ?? 'transferencia';
			if (tipo === 'cheque_tercero' && terceros.length) {
				medios.push({
					tipo,
					importe: valor,
					detalle: `${forma}: ${terceros
						.map(
							(c) =>
								`${bancos.get(c.cod_banco) ?? 'Banco'} N° ${limpiar(c.nro_cheque)} vto ${c.fecha_vencimiento.slice(0, 10)} $${numero(c.importe)}`
						)
						.join(' · ')}`
				});
				continue;
			}
			if (tipo === 'transferencia' && propios.length) {
				const suma = redondear(propios.reduce((s, c) => s + numero(c.importe), 0));
				if (Math.abs(suma - valor) < 0.02) {
					for (const c of propios) {
						medios.push({
							tipo: 'cheque_propio',
							importe: redondear(numero(c.importe)),
							detalle: `${forma} · cheque N° ${limpiar(c.nro_cheque)} vto ${(c.fecha_vencimiento || c.fecha_emision).slice(0, 10)}`
						});
					}
					continue;
				}
			}
			medios.push({ tipo, importe: valor, detalle: forma });
		}

		const sumaMedios = () => redondear(medios.reduce((s, x) => s + x.importe, 0));
		const diferencia = redondear(total - sumaMedios());
		if (Math.abs(diferencia) >= 0.01) {
			estadisticas.mediosAjustados++;
			if (diferencia > 0) {
				medios.push({ tipo: 'efectivo', importe: diferencia, detalle: 'Sin detalle en Manager' });
			} else {
				let resto = -diferencia;
				for (const medio of [...medios].reverse()) {
					if (medio.tipo === 'retencion') continue;
					const quita = Math.min(resto, medio.importe - 0.01);
					medio.importe = redondear(medio.importe - quita);
					resto = redondear(resto - quita);
					if (resto <= 0) break;
				}
			}
		}

		const orden = {
			origen,
			existente: ordenExistente.get(origen) ?? ordenAMano?.id ?? null,
			numero: nroOrden,
			proveedor_id,
			fecha: m.fecha.slice(0, 10),
			total,
			regimen,
			base,
			observaciones: `Manager: OP ${limpiar(o?.nro_cpbte_op) || m.nro}${o?.tipo_orden === 'A' ? ' · anticipo' : ''}${limpiar(o?.detalle) ? ` · ${limpiar(o.detalle)}` : ''}`,
			medios,
			imputaciones: [],
			disponible: total
		};
		ordenes.push(orden);
		ordenPorNumero.set(m.nro_transaccion, orden);
	}

	const ordenesSueltas = new Set(ordenesAMano.map((o) => o.id));
	const porId = new Map(comprobantes.filter((c) => c.existente).map((c) => [c.existente, c]));
	for (const i of sistema.imputaciones) {
		const comprobante = porId.get(i.comprobante_id);
		if (comprobante && ordenesSueltas.has(i.orden_pago_id)) {
			comprobante.imputado = redondear(comprobante.imputado + Number(i.importe));
		}
	}

	const imputar = (orden, comprobante, importe) => {
		const saldo = redondear(comprobante.total - comprobante.pagado_previo - comprobante.imputado);
		const posible = redondear(Math.min(importe, saldo));
		if (posible < importe - 0.01) estadisticas.imputacionesRecortadas++;
		if (posible <= 0) return 0;
		const existente = orden.imputaciones.find((i) => i.comprobante === comprobante);
		if (existente) existente.importe = redondear(existente.importe + posible);
		else orden.imputaciones.push({ comprobante, importe: posible });
		comprobante.imputado = redondear(comprobante.imputado + posible);
		orden.disponible = redondear(orden.disponible + (comprobante.credito ? posible : -posible));
		return posible;
	};

	for (const orden of ordenes) {
		const nro = orden.origen.split(':').at(-1);
		const filas = imputacionesManager.get(nro) ?? [];
		const creditos = filas.filter((p) => p.tipo_transaccion !== 'AD' && numero(p.importe) < 0);
		const debitos = filas.filter((p) => p.tipo_transaccion !== 'AD' && numero(p.importe) > 0);
		const anticipos = filas.filter((p) => p.tipo_transaccion === 'AD');
		for (const p of creditos) {
			const comprobante = comprobantePorTransaccion.get(p.nro_transaccion);
			if (comprobante?.credito && !comprobante.pagado_previo) {
				imputar(orden, comprobante, redondear(-numero(p.importe)));
			}
		}
		const fuentes = [
			orden,
			...anticipos.map((p) => ordenPorNumero.get(p.nro_transaccion)).filter(Boolean)
		];
		for (const p of debitos) {
			const comprobante = comprobantePorTransaccion.get(p.nro_transaccion);
			if (!comprobante || comprobante.credito || comprobante.pagado_previo) continue;
			let restante = redondear(numero(p.importe));
			for (const fuente of fuentes) {
				if (restante <= 0) break;
				const usar = redondear(Math.min(restante, fuente.disponible));
				if (usar <= 0) continue;
				restante = redondear(restante - imputar(fuente, comprobante, usar));
			}
		}
	}

	const pendiente = (c) => redondear(c.total - c.pagado_previo - c.imputado);
	const porProveedor = new Map();
	for (const c of comprobantes) {
		const grupo = porProveedor.get(c.proveedor_id) ?? { comprobantes: [], ordenes: [] };
		grupo.comprobantes.push(c);
		porProveedor.set(c.proveedor_id, grupo);
	}
	for (const o of ordenes) {
		const grupo = porProveedor.get(o.proveedor_id) ?? { comprobantes: [], ordenes: [] };
		grupo.ordenes.push(o);
		porProveedor.set(o.proveedor_id, grupo);
	}
	const cantidadAntes = ordenes.reduce((s, o) => s + o.imputaciones.length, 0);
	for (const grupo of porProveedor.values()) {
		const debitos = grupo.comprobantes
			.filter((c) => !c.credito && !c.existente)
			.sort((a, b) => a.fecha.localeCompare(b.fecha));
		const siguienteDebito = () => debitos.find((c) => pendiente(c) > 0.009);
		for (const orden of grupo.ordenes) {
			if (orden.existente) continue;
			let debito;
			while (orden.disponible > 0.009 && (debito = siguienteDebito())) {
				imputar(orden, debito, Math.min(orden.disponible, pendiente(debito)));
			}
		}
		const destino = grupo.ordenes.filter((o) => !o.existente).at(-1);
		if (!destino) continue;
		const creditos = grupo.comprobantes
			.filter((c) => c.credito && !c.existente)
			.sort((a, b) => a.fecha.localeCompare(b.fecha));
		for (const credito of creditos) {
			let debito;
			while (pendiente(credito) > 0.009 && (debito = siguienteDebito())) {
				const importe = redondear(Math.min(pendiente(credito), pendiente(debito)));
				imputar(destino, credito, importe);
				imputar(destino, debito, importe);
			}
		}
	}
	estadisticas.imputacionesAutomaticas =
		ordenes.reduce((s, o) => s + o.imputaciones.length, 0) - cantidadAntes;

	for (const [codigo, importe] of sinProveedor) {
		avisos.push(`Proveedor Manager ${codigo} no está en el sistema: ${importe} sin importar`);
	}

	const saldoManager = new Map(
		tabla('comp_acreedores').map((a) => [a.cod_acreedor, redondear(numero(a.saldo_cc))])
	);
	const saldoEsperado = new Map();
	for (const [codigo, saldo] of saldoManager) {
		const id = proveedorDe.get(codigo);
		if (id) saldoEsperado.set(id, redondear((saldoEsperado.get(id) ?? 0) + saldo));
	}
	const saldoPlan = new Map();
	const sumar = (id, v) => saldoPlan.set(id, redondear((saldoPlan.get(id) ?? 0) + v));
	for (const c of comprobantes) {
		const saldo = redondear(c.total - c.pagado_previo - c.imputado);
		sumar(c.proveedor_id, c.credito ? -saldo : saldo);
	}
	for (const o of ordenes) sumar(o.proveedor_id, -Math.max(o.disponible, 0));
	const diferencias = [];
	for (const [id, esperado] of saldoEsperado) {
		const calculado = saldoPlan.get(id) ?? 0;
		if (Math.abs(calculado - esperado) >= 0.05) diferencias.push({ id, esperado, calculado });
	}

	return {
		comprobantes,
		ordenes,
		adoptados,
		avisos,
		estadisticas,
		diferencias,
		proveedorDe,
		saldoEsperado,
		saldoPlan
	};
}

function resumen(plan) {
	const nuevosC = plan.comprobantes.filter((c) => !c.existente);
	const nuevasO = plan.ordenes.filter((o) => !o.existente);
	return {
		'Comprobantes de compra': plan.comprobantes.length,
		'Comprobantes nuevos': nuevosC.length,
		'Cargados a mano que coinciden': plan.adoptados.length,
		'De contado (ya pagados)': nuevosC.filter((c) => c.pagado_previo).length,
		'Notas de crédito': nuevosC.filter((c) => c.credito).length,
		'Órdenes de pago': plan.ordenes.length,
		'Órdenes nuevas': nuevasO.length,
		Imputaciones: nuevasO.reduce((s, o) => s + o.imputaciones.length, 0),
		'Retenciones de Ganancias': nuevasO.reduce(
			(s, o) => s + o.medios.filter((m) => m.tipo === 'retencion').length,
			0
		),
		'Órdenes con medios ajustados': plan.estadisticas.mediosAjustados,
		'Retenciones sin certificado': plan.estadisticas.retencionesSinCertificado,
		'Imputaciones recortadas': plan.estadisticas.imputacionesRecortadas,
		'Imputaciones por antigüedad': plan.estadisticas.imputacionesAutomaticas,
		'Deuda total según Manager': redondear(
			[...plan.saldoEsperado.values()].reduce((s, v) => s + v, 0)
		),
		'Deuda total importada': redondear([...plan.saldoPlan.values()].reduce((s, v) => s + v, 0)),
		'Proveedores con saldo distinto a Manager': plan.diferencias.length,
		Avisos: plan.avisos.length
	};
}

function escribirRevision(plan, archivo) {
	const libro = XLSX.utils.book_new();
	const hoja = (nombre, filas) =>
		XLSX.utils.book_append_sheet(
			libro,
			XLSX.utils.json_to_sheet(filas.length ? filas : [{ '': 'Sin filas' }]),
			nombre
		);
	hoja(
		'Resumen',
		Object.entries(resumen(plan)).map(([Concepto, Valor]) => ({ Concepto, Valor }))
	);
	hoja(
		'Diferencias de saldo',
		plan.diferencias.map((d) => ({
			Proveedor: d.id,
			Manager: d.esperado,
			Importado: d.calculado
		}))
	);
	hoja(
		'Avisos',
		plan.avisos.map((Aviso) => ({ Aviso }))
	);
	XLSX.writeFile(libro, archivo);
}

async function aplicar(pool, plan) {
	const cliente = await pool.connect();
	try {
		await cliente.query('begin');
		const insertar = async (tabla, datos) => {
			const columnas = Object.keys(datos);
			const { rows } = await cliente.query(
				`insert into ${tabla} (${columnas.join(', ')}) values (${columnas.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
				Object.values(datos)
			);
			return rows[0].id;
		};
		for (const { tabla, id, origen } of plan.adoptados) {
			await cliente.query(
				`update ${tabla} set origen_externo = $1 where id = $2 and origen_externo is null`,
				[origen, id]
			);
		}
		for (const c of plan.comprobantes) {
			if (c.existente) {
				c.id = c.existente;
				continue;
			}
			c.id = await insertar('comprobantes_compra', {
				proveedor_id: c.proveedor_id,
				tipo: c.tipo,
				punto_venta: c.punto_venta,
				numero: c.numero,
				fecha: fechaArgentina(c.fecha),
				fecha_vencimiento: c.vencimiento ? fechaArgentina(c.vencimiento) : null,
				moneda: 'ARS',
				...c.montos,
				total: c.total,
				categoria: 'otros',
				descripcion: c.descripcion,
				pagado_previo: c.pagado_previo,
				origen_externo: c.origen
			});
		}
		for (const o of plan.ordenes) {
			if (o.existente) continue;
			const id = await insertar('ordenes_pago', {
				numero: o.numero,
				proveedor_id: o.proveedor_id,
				fecha: fechaArgentina(o.fecha),
				moneda: 'ARS',
				total: o.total,
				base_ganancias: o.base,
				regimen_ganancias: o.regimen,
				observaciones: o.observaciones,
				origen_externo: o.origen
			});
			for (const m of o.medios) {
				if (m.importe <= 0) continue;
				await insertar('orden_pago_medios', {
					orden_pago_id: id,
					tipo: m.tipo,
					importe: m.importe,
					regimen: m.regimen ?? null,
					base_imponible: m.base_imponible ?? null,
					certificado: m.certificado ?? null,
					detalle: m.detalle
				});
			}
			for (const i of o.imputaciones) {
				await insertar('orden_pago_imputaciones', {
					orden_pago_id: id,
					comprobante_id: i.comprobante.id,
					importe: i.importe
				});
			}
		}
		await cliente.query('commit');
	} catch (error) {
		await cliente.query('rollback');
		throw error;
	} finally {
		cliente.release();
	}
}

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL es obligatorio');
const tabla = leerExport(
	opciones.export,
	opciones.reload ?? path.join(opciones.export, 'reload.sql')
);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
	const plan = armarPlan(tabla, await datosSistema(pool));
	const revision = opciones.revision ?? `revision-manager-compras-${HOY}.xlsx`;
	escribirRevision(plan, revision);
	for (const [concepto, valor] of Object.entries(resumen(plan))) {
		console.log(`[manager] ${concepto}: ${valor}`);
	}
	console.log(`[manager] Revisión en ${revision}`);
	if (opciones.aplicar) {
		if (plan.diferencias.length) {
			throw new Error(
				'Hay proveedores cuyo saldo no coincide con Manager; revisá antes de aplicar'
			);
		}
		await aplicar(pool, plan);
		console.log('[manager] Importación aplicada.');
	} else {
		console.log('[manager] Prueba sin cambios. Agregá --aplicar para importar.');
	}
} catch (error) {
	console.error(`[manager] ${error.stack ?? error.message}`);
	process.exitCode = 1;
} finally {
	await pool.end();
}
