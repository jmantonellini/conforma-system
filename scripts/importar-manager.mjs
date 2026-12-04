import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import * as XLSX from 'xlsx';

const { values: opciones } = parseArgs({
	options: {
		export: { type: 'string' },
		reload: { type: 'string' },
		corte: { type: 'string' },
		saldos: { type: 'string' },
		'plantilla-saldos': { type: 'string' },
		revision: { type: 'string' },
		aplicar: { type: 'boolean', default: false }
	}
});

const uso = `Uso: node scripts/importar-manager.mjs --export <carpeta> --corte AAAA-MM-DD
  [--reload <reload.sql>] [--plantilla-saldos saldos.json] [--saldos saldos.json]
  [--revision revision.xlsx] [--aplicar]`;

if (!opciones.export || !/^\d{4}-\d{2}-\d{2}$/.test(opciones.corte ?? '')) {
	console.error(uso);
	process.exit(1);
}

const corte = opciones.corte;
const DIAS_TOLERANCIA = 30;
const DESDE_PROVEEDORES = sumarDias(corte, -730);
const DESDE_CHEQUES = sumarDias(corte, -DIAS_TOLERANCIA);
const MARCA = 'Importado de Manager';

function sumarDias(fecha, dias) {
	const d = new Date(`${fecha}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + dias);
	return d.toISOString().slice(0, 10);
}

const fechaArgentina = (valor) => new Date(`${valor.slice(0, 10)}T12:00:00-03:00`);
const numero = (valor) => (valor ? Number(valor) : 0);
const redondear = (valor) => Math.round(valor * 100) / 100;
const digitos = (valor) => (valor ?? '').replace(/\D/g, '');
const limpiar = (valor) => (valor ?? '').replace(/\s+/g, ' ').trim();

function leerCampos(texto) {
	const filas = [];
	let fila = [];
	let campo = '';
	let entreComillas = false;
	let citado = false;
	for (let i = 0; i < texto.length; i++) {
		const c = texto[i];
		if (entreComillas) {
			if (c === '\\') {
				const siguiente = texto[++i];
				if (siguiente === 'n') campo += '\n';
				else if (siguiente === 't') campo += '\t';
				else if (siguiente === 'x') {
					campo += String.fromCharCode(parseInt(texto.slice(i + 1, i + 3), 16));
					i += 2;
				} else campo += siguiente;
			} else if (c === "'") entreComillas = false;
			else campo += c;
		} else if (c === "'") {
			entreComillas = true;
			citado = true;
		} else if (c === ',') {
			fila.push(citado ? campo : campo.trim());
			campo = '';
			citado = false;
		} else if (c === '\n') {
			fila.push(citado ? campo : campo.trim());
			filas.push(fila);
			fila = [];
			campo = '';
			citado = false;
		} else if (c !== '\r') campo += c;
	}
	if (campo || fila.length) {
		fila.push(citado ? campo : campo.trim());
		filas.push(fila);
	}
	return filas;
}

function leerExport(carpeta, reload) {
	const sqlReload = fs.readFileSync(reload, 'latin1');
	const tablas = new Map();
	const patron = /LOAD TABLE "\w+"\."(\w+)" \(([^)]*)\)\s+FROM '[^']*\/(\d+)\.dat'/g;
	for (const [, nombre, columnas, archivo] of sqlReload.matchAll(patron)) {
		tablas.set(nombre, { archivo, columnas: columnas.split(',').map((c) => c.replace(/"/g, '')) });
	}
	const cache = new Map();
	return (nombre) => {
		if (cache.has(nombre)) return cache.get(nombre);
		const tabla = tablas.get(nombre);
		if (!tabla) throw new Error(`La tabla ${nombre} no está en el export`);
		const texto = fs.readFileSync(path.join(carpeta, `${tabla.archivo}.dat`), 'latin1');
		const filas = leerCampos(texto).map((valores) => {
			if (valores.length !== tabla.columnas.length) {
				throw new Error(`${nombre}: ${valores.length} campos en vez de ${tabla.columnas.length}`);
			}
			return Object.fromEntries(tabla.columnas.map((c, i) => [c, valores[i]]));
		});
		cache.set(nombre, filas);
		return filas;
	};
}

const CONDICION_IVA = {
	RI: 'responsable_inscripto',
	MNT: 'monotributo',
	EX: 'exento',
	CF: 'consumidor_final'
};

function tipoCompra(tipo, letra) {
	const porLetra = {
		FC: { A: 'FA', B: 'FB', C: 'FC', M: 'FM' },
		ND: { A: 'NDA', B: 'NDB', C: 'NDC' },
		NC: { A: 'NCA', B: 'NCB', C: 'NCC' }
	};
	if (tipo === 'TK') return 'TK';
	return porLetra[tipo]?.[letra] ?? 'OTRO';
}

function nombreCuenta(descripcion) {
	return limpiar(descripcion)
		.toLowerCase()
		.replace(/(^|\s)\S/g, (l) => l.toUpperCase())
		.replace(/\bBbva\b/, 'BBVA');
}

async function datosSistema(pool) {
	const [contactos, regimenes, existentes, pedidos, proveedores] = await Promise.all([
		pool.query(
			`select id, razon_social, cuit, historico from contactos where cuit is not null order by historico, id`
		),
		pool.query(`select codigo from regimenes_retencion where activo`),
		pool.query(`select count(*)::int as cantidad from comprobantes_compra where saldo_inicial`),
		pool.query(`
			select p.contacto_id, p.moneda,
				sum(p.precio_total - coalesce(p.anticipo, 0) - coalesce((
					select sum(monto_aplicado) from pagos where pedido_id = p.id
				), 0)) as saldo
			from pedidos p join estados e on e.id = p.estado_id
			where not p.historico and e.slug <> 'cancelado'
			group by p.contacto_id, p.moneda`),
		pool.query(`select id, contacto_id, codigo from proveedores`)
	]);
	const porCuit = new Map();
	for (const c of contactos.rows) {
		const cuit = digitos(c.cuit);
		if (cuit.length === 11 && !porCuit.has(cuit)) porCuit.set(cuit, c);
	}
	const saldosPedidos = new Map();
	for (const fila of pedidos.rows) {
		const actual = saldosPedidos.get(fila.contacto_id) ?? { ARS: 0, USD: 0 };
		actual[fila.moneda === 'USD' ? 'USD' : 'ARS'] += Number(fila.saldo);
		saldosPedidos.set(fila.contacto_id, actual);
	}
	return {
		porCuit,
		regimenes: new Set(regimenes.rows.map((r) => r.codigo)),
		yaImportado: existentes.rows[0].cantidad > 0,
		saldosPedidos,
		proveedorPorContacto: new Map(proveedores.rows.map((p) => [p.contacto_id, p])),
		codigosProveedor: new Set(proveedores.rows.map((p) => p.codigo).filter(Boolean))
	};
}

function cuentasManager(tabla) {
	const plan = new Map(tabla('cont_plan_cuentas').map((c) => [c.cod_cuenta, c.descripcion]));
	const ultimo = new Map();
	const anotar = (codigo, fecha) => {
		if (codigo && fecha && fecha > (ultimo.get(codigo) ?? '')) ultimo.set(codigo, fecha);
	};
	for (const m of tabla('banc_cuentas_corrientes')) {
		anotar(m.cod_cuenta_cont_banco, m.fecha_vencimiento || m.fecha_conciliacion);
	}
	for (const c of tabla('banc_cheques_propios')) anotar(c.cod_cuenta_cont_banco, c.fecha_emision);
	return [...ultimo]
		.filter(([, fecha]) => fecha.slice(0, 10) >= sumarDias(corte, -365))
		.map(([codigo]) => ({
			manager: codigo,
			nombre: nombreCuenta(plan.get(codigo) ?? codigo),
			tipo: 'banco',
			banco: nombreCuenta(plan.get(codigo) ?? codigo).replace(/^Banco\s+/i, ''),
			saldo: null
		}));
}

function armarPlan(tabla, sistema, saldos) {
	const avisos = [];
	const noImportado = [];

	const conceptos = new Map(
		tabla('comp_tipos_retenciones_conceptos')
			.filter((c) => c.cod_tipo_retencion === '1')
			.map((c) => [c.cod_concepto, c])
	);
	const retencionPorAcreedor = new Map(
		tabla('comp_acreedores_retenciones')
			.filter((r) => r.cod_tipo_retencion === '1')
			.map((r) => [r.cod_acreedor, r])
	);

	const comprobantesManager = new Map(
		tabla('comp_cpbtes_acreedores').map((c) => [c.nro_transaccion, c])
	);
	const ultimaCompra = new Map();
	for (const c of comprobantesManager.values()) {
		const fecha = c.fecha.slice(0, 10);
		if (fecha > (ultimaCompra.get(c.cod_acreedor) ?? '')) ultimaCompra.set(c.cod_acreedor, fecha);
	}
	const vencimientos = new Map();
	for (const cuota of tabla('comp_cuotas_cpbte_acreedor')) {
		const fecha = cuota.vencimiento.slice(0, 10);
		if (fecha > (vencimientos.get(cuota.nro_transaccion) ?? '')) {
			vencimientos.set(cuota.nro_transaccion, fecha);
		}
	}

	const proveedores = [];
	const proveedorPorCodigo = new Map();
	const codigosUsados = new Set(sistema.codigosProveedor);
	for (const a of tabla('comp_acreedores')) {
		const saldo = redondear(numero(a.saldo_cc));
		const reciente = (ultimaCompra.get(a.cod_acreedor) ?? '') >= DESDE_PROVEEDORES;
		if (a.activo_sn !== 'S' || (!reciente && Math.abs(saldo) < 1)) continue;
		const cuit = digitos(a.cuit);
		const retencion = retencionPorAcreedor.get(a.cod_acreedor);
		const concepto = conceptos.get(retencion?.cod_concepto);
		const siap = concepto?.cod_siap;
		const excluido = ['0', '1'].includes(retencion?.cod_situacion);
		let regimen = null;
		if (siap && siap !== '1') {
			if (sistema.regimenes.has(siap)) regimen = siap;
			else
				noImportado.push({
					tipo: 'Régimen de Ganancias',
					detalle: `${limpiar(a.razon_social)}: ${limpiar(concepto.reducida || concepto.descripcion)} (código ${siap})`,
					importe: null,
					motivo: 'El régimen no está cargado en el sistema; asignalo a mano en el proveedor'
				});
		}
		const contacto = cuit.length === 11 ? sistema.porCuit.get(cuit) : undefined;
		const existente = contacto ? sistema.proveedorPorContacto.get(contacto.id) : undefined;
		const codigo = existente?.codigo ?? (codigosUsados.has(a.cod_acreedor) ? null : a.cod_acreedor);
		if (codigo) codigosUsados.add(codigo);
		const proveedor = {
			manager: a.cod_acreedor,
			razon_social: limpiar(a.razon_social),
			cuit: cuit.length === 11 ? cuit : null,
			telefono: limpiar(a.telefono) || null,
			calle: limpiar(a.direccion) || null,
			condicion_iva: CONDICION_IVA[a.situacioniva] ?? 'responsable_inscripto',
			regimen,
			excluido,
			codigo,
			saldo,
			contacto_id: contacto?.id ?? null,
			proveedor_id: existente?.id ?? null
		};
		if (!proveedor.cuit) {
			avisos.push(`${proveedor.razon_social} no tiene CUIT válido en Manager`);
		}
		if (saldo < -1) {
			noImportado.push({
				tipo: 'Saldo a favor con proveedor',
				detalle: proveedor.razon_social,
				importe: -saldo,
				motivo: 'Le pagamos de más en Manager; si sigue vigente, cargalo como pago a cuenta'
			});
		}
		proveedores.push(proveedor);
		proveedorPorCodigo.set(a.cod_acreedor, proveedor);
	}

	const movimientosCC = new Map();
	for (const m of tabla('comp_cuentas_corrientes')) {
		if (m.tipodepago === 'CTDO') continue;
		const lista = movimientosCC.get(m.acreedor) ?? [];
		lista.push(m);
		movimientosCC.set(m.acreedor, lista);
	}

	const comprobantes = [];
	const claves = new Set();
	for (const proveedor of proveedores) {
		if (proveedor.saldo < 1) continue;
		const candidatos = (movimientosCC.get(proveedor.manager) ?? [])
			.filter((m) => m.transaccion !== 'OP' && numero(m.importe) > 0)
			.sort(
				(a, b) =>
					b.fecha.localeCompare(a.fecha) || numero(b.nro_transaccion) - numero(a.nro_transaccion)
			);
		let restante = proveedor.saldo;
		for (const m of candidatos) {
			if (restante < 0.01) break;
			const total = redondear(numero(m.importe));
			const pendiente = redondear(Math.min(total, restante));
			restante = redondear(restante - pendiente);
			const c = comprobantesManager.get(m.nro_transaccion);
			const tipo = tipoCompra(m.transaccion, m.tipocomprobante);
			const gravado = numero(c?.subtotal_gravado);
			const iva = numero(c?.iva_ri) + numero(c?.iva_rni) + numero(c?.iva_servicios);
			const alicuota = gravado ? iva / gravado : 0;
			const campoIva =
				Math.abs(alicuota - 0.105) < 0.01
					? 'iva_105'
					: Math.abs(alicuota - 0.27) < 0.01
						? 'iva_27'
						: 'iva_21';
			const montos = {
				neto_gravado: redondear(gravado),
				iva_21: 0,
				iva_105: 0,
				iva_27: 0,
				exento: redondear(numero(c?.subtotal_exento)),
				percepcion_iva: redondear(numero(c?.perc_iva)),
				percepcion_iibb: redondear(numero(c?.perc_ing_brutos)),
				otros_impuestos: redondear(numero(c?.imp_internos) + numero(c?.imp_itc))
			};
			montos[campoIva] = redondear(iva);
			const sumado = Object.values(montos).reduce((s, v) => s + v, 0);
			const diferencia = redondear(total - sumado);
			if (diferencia > 0) montos.otros_impuestos = redondear(montos.otros_impuestos + diferencia);
			else if (diferencia < 0) {
				montos.neto_gravado = redondear(Math.max(montos.neto_gravado + diferencia, 0));
			}
			const puntoVenta = Number.parseInt(m.ptoventa, 10) || null;
			let nro = Number.parseInt(m.nro, 10) || null;
			const clave = `${proveedor.cuit ?? proveedor.manager}|${tipo}|${puntoVenta}|${nro}`;
			if (claves.has(clave)) nro = null;
			claves.add(clave);
			comprobantes.push({
				proveedor,
				tipo,
				punto_venta: puntoVenta,
				numero: nro,
				fecha: m.fecha.slice(0, 10),
				vencimiento: vencimientos.get(m.nro_transaccion) ?? null,
				total,
				pagado_previo: redondear(total - pendiente),
				pendiente,
				montos,
				descripcion: `${MARCA}: ${m.transaccion} ${m.tipocomprobante} ${m.ptoventa}-${m.nro}`
			});
		}
		if (restante >= 1) {
			avisos.push(
				`${proveedor.razon_social}: faltan comprobantes para cubrir ${restante.toFixed(2)} del saldo`
			);
		}
	}

	const bancos = new Map(tabla('banc_bancos').map((b) => [b.cod_banco, limpiar(b.descripcion)]));
	const clientes = new Map(tabla('clientes').map((c) => [c.codigo, c]));

	const chequesTerceros = [];
	for (const c of tabla('banc_cheques_terceros')) {
		if (c.estado_cheque !== 'E') continue;
		const vencimiento = c.fecha_vencimiento.slice(0, 10);
		const cliente = clientes.get(c.cod_cliente);
		const librador = limpiar(c.razon_social_emisor) || limpiar(cliente?.razon_social) || null;
		const cuitLibrador = digitos(c.cuit_emisor) || digitos(cliente?.cuit) || null;
		const cheque = {
			banco: bancos.get(c.cod_banco) ?? `Banco ${c.cod_banco}`,
			numero: limpiar(c.nro_cheque),
			electronico: c.tipo_cheque === 'E',
			librador,
			cuit_librador: cuitLibrador,
			cliente: limpiar(cliente?.razon_social) || null,
			contacto_id: sistema.porCuit.get(digitos(cliente?.cuit))?.id ?? null,
			emision: c.fecha_emision ? c.fecha_emision.slice(0, 10) : null,
			pago: vencimiento,
			importe: redondear(numero(c.importe)),
			interno: c.nro_interno
		};
		if (vencimiento >= DESDE_CHEQUES && cheque.importe > 0) chequesTerceros.push(cheque);
		else
			noImportado.push({
				tipo: 'Cheque de tercero',
				detalle: `${cheque.banco} N° ${cheque.numero} · ${cheque.librador ?? ''} · vence ${vencimiento}`,
				importe: cheque.importe,
				motivo: `Venció antes del ${DESDE_CHEQUES}: seguramente se depositó sin darlo de baja en Manager`
			});
	}

	const cuentas = (saldos?.cuentas ?? []).map((c) => ({
		...c,
		saldo: c.saldo === null || c.saldo === undefined ? null : redondear(Number(c.saldo))
	}));
	const cuentaPorManager = new Map(cuentas.filter((c) => c.manager).map((c) => [c.manager, c]));
	for (const c of cuentas) {
		if (c.saldo === null) avisos.push(`La cuenta ${c.nombre} no tiene saldo inicial cargado`);
	}

	const acreedores = new Map(tabla('comp_acreedores').map((a) => [a.cod_acreedor, a]));
	const chequesPropios = [];
	let propiosViejos = 0;
	for (const c of tabla('banc_cheques_propios')) {
		if (c.estado_cheque !== 'P' || c.fecha_conciliacion || c.fecha_anulacion) continue;
		const vencimiento = c.fecha_vencimiento.slice(0, 10);
		if (vencimiento < DESDE_CHEQUES) {
			propiosViejos++;
			continue;
		}
		const cuenta = cuentaPorManager.get(c.cod_cuenta_cont_banco);
		const acreedor = acreedores.get(c.cod_acreedor);
		const cheque = {
			cuenta,
			cuenta_manager: c.cod_cuenta_cont_banco,
			numero: limpiar(c.nro_cheque),
			electronico: c.tipo_cheque === 'E',
			proveedor: proveedorPorCodigo.get(c.cod_acreedor) ?? null,
			beneficiario: limpiar(acreedor?.razon_social) || limpiar(c.titular_cheque) || null,
			emision: c.fecha_emision ? c.fecha_emision.slice(0, 10) : null,
			pago: vencimiento,
			importe: redondear(numero(c.importe))
		};
		if (cheque.importe <= 0) continue;
		if (!cuenta) {
			noImportado.push({
				tipo: 'Cheque propio',
				detalle: `N° ${cheque.numero} · ${cheque.beneficiario ?? ''} · vence ${vencimiento}`,
				importe: cheque.importe,
				motivo: `Es de la cuenta ${c.cod_cuenta_cont_banco} de Manager, que no está en el archivo de saldos`
			});
			continue;
		}
		chequesPropios.push(cheque);
	}
	if (propiosViejos) {
		noImportado.push({
			tipo: 'Cheques propios',
			detalle: `${propiosViejos} cheques emitidos que vencieron antes del ${DESDE_CHEQUES}`,
			importe: null,
			motivo: 'Manager nunca los concilió; se asumen debitados'
		});
	}

	const revisionClientes = [];
	for (const c of tabla('clientes')) {
		const saldo = redondear(-numero(c.saldo_cc));
		const contacto = sistema.porCuit.get(digitos(c.cuit));
		const pedidos = contacto ? sistema.saldosPedidos.get(contacto.id) : undefined;
		if (Math.abs(saldo) < 1 && !(pedidos && (pedidos.ARS > 1 || pedidos.USD > 1))) continue;
		revisionClientes.push({
			cliente: limpiar(c.razon_social),
			cuit: digitos(c.cuit),
			manager: saldo,
			ars: redondear(pedidos?.ARS ?? 0),
			usd: redondear(pedidos?.USD ?? 0),
			en_sistema: Boolean(contacto)
		});
	}

	return {
		proveedores,
		comprobantes,
		chequesTerceros,
		chequesPropios,
		cuentas,
		revisionClientes,
		noImportado,
		avisos
	};
}

const suma = (filas, campo) => redondear(filas.reduce((s, f) => s + (f[campo] ?? 0), 0));

function escribirRevision(plan, archivo) {
	const libro = XLSX.utils.book_new();
	const hoja = (nombre, filas) =>
		XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas), nombre);
	const nuevos = plan.proveedores.filter((p) => !p.contacto_id).length;
	hoja('Resumen', [
		{ Concepto: 'Fecha de corte', Valor: corte },
		{ Concepto: 'Proveedores', Valor: plan.proveedores.length },
		{ Concepto: 'Proveedores sin contacto en el sistema (se crean)', Valor: nuevos },
		{ Concepto: 'Comprobantes de compra pendientes', Valor: plan.comprobantes.length },
		{ Concepto: 'Deuda con proveedores', Valor: suma(plan.comprobantes, 'pendiente') },
		{ Concepto: 'Cheques de terceros en cartera', Valor: plan.chequesTerceros.length },
		{ Concepto: 'Importe en cartera', Valor: suma(plan.chequesTerceros, 'importe') },
		{ Concepto: 'Cheques propios sin debitar', Valor: plan.chequesPropios.length },
		{ Concepto: 'Importe sin debitar', Valor: suma(plan.chequesPropios, 'importe') },
		...plan.avisos.map((a) => ({ Concepto: 'Aviso', Valor: a }))
	]);
	hoja(
		'Cuentas',
		plan.cuentas.map((c) => ({
			Cuenta: c.nombre,
			Tipo: c.tipo,
			'Cuenta en Manager': c.manager ?? '',
			'Saldo según resumen': c.saldo
		}))
	);
	hoja(
		'Proveedores',
		plan.proveedores.map((p) => ({
			Código: p.manager,
			'Razón social': p.razon_social,
			CUIT: p.cuit ?? '',
			'Condición IVA': p.condicion_iva,
			'Régimen Ganancias': p.regimen ?? '',
			'Excluido de Ganancias': p.excluido ? 'Sí' : '',
			'Saldo en Manager': p.saldo,
			'En el sistema': p.contacto_id ? 'Ya existe' : 'Nuevo'
		}))
	);
	hoja(
		'Compras pendientes',
		plan.comprobantes.map((c) => ({
			Proveedor: c.proveedor.razon_social,
			Comprobante: c.descripcion.replace(`${MARCA}: `, ''),
			Fecha: c.fecha,
			Vencimiento: c.vencimiento ?? '',
			Total: c.total,
			'Pagado en Manager': c.pagado_previo,
			Pendiente: c.pendiente
		}))
	);
	hoja(
		'Cheques en cartera',
		plan.chequesTerceros.map((c) => ({
			Banco: c.banco,
			Número: c.numero,
			Electrónico: c.electronico ? 'Sí' : '',
			Librador: c.librador ?? '',
			CUIT: c.cuit_librador ?? '',
			'Recibido de': c.cliente ?? '',
			Emisión: c.emision ?? '',
			'Fecha de pago': c.pago,
			Importe: c.importe
		}))
	);
	hoja(
		'Cheques propios',
		plan.chequesPropios.map((c) => ({
			Cuenta: c.cuenta.nombre,
			Número: c.numero,
			Electrónico: c.electronico ? 'Sí' : '',
			Beneficiario: c.beneficiario ?? '',
			Emisión: c.emision ?? '',
			'Fecha de pago': c.pago,
			Importe: c.importe
		}))
	);
	hoja(
		'No importado',
		plan.noImportado.map((n) => ({
			Tipo: n.tipo,
			Detalle: n.detalle,
			Importe: n.importe ?? '',
			Motivo: n.motivo
		}))
	);
	hoja(
		'Clientes',
		plan.revisionClientes
			.sort((a, b) => b.manager - a.manager)
			.map((c) => ({
				Cliente: c.cliente,
				CUIT: c.cuit,
				'Nos debe según Manager': c.manager,
				'Saldo de pedidos en el sistema (ARS)': c.ars,
				'Saldo de pedidos en el sistema (USD)': c.usd,
				'Está en el sistema': c.en_sistema ? 'Sí' : 'No'
			}))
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

		const contactoPorCuit = new Map();
		const proveedorPorContacto = new Map();
		for (const p of plan.proveedores) {
			if (!p.contacto_id && p.cuit) p.contacto_id = contactoPorCuit.get(p.cuit) ?? null;
			if (!p.contacto_id) {
				p.contacto_id = await insertar('contactos', {
					razon_social: p.razon_social,
					cuit: p.cuit,
					condicion_iva: p.condicion_iva,
					telefono: p.telefono,
					calle: p.calle,
					es_cliente: false
				});
				if (p.cuit) contactoPorCuit.set(p.cuit, p.contacto_id);
			}
			p.proveedor_id ??= proveedorPorContacto.get(p.contacto_id) ?? null;
			if (p.proveedor_id) {
				await cliente.query(
					`update proveedores set
						condicion_iva = $2,
						regimen_ganancias = coalesce(regimen_ganancias, $3),
						excluido_ganancias = excluido_ganancias or $4,
						codigo = coalesce(codigo, $5)
					where id = $1`,
					[p.proveedor_id, p.condicion_iva, p.regimen, p.excluido, p.codigo]
				);
			} else {
				p.proveedor_id = await insertar('proveedores', {
					contacto_id: p.contacto_id,
					codigo: p.codigo,
					condicion_iva: p.condicion_iva,
					regimen_ganancias: p.regimen,
					excluido_ganancias: p.excluido
				});
			}
			proveedorPorContacto.set(p.contacto_id, p.proveedor_id);
		}

		for (const c of plan.comprobantes) {
			await insertar('comprobantes_compra', {
				proveedor_id: c.proveedor.proveedor_id,
				tipo: c.tipo,
				punto_venta: c.punto_venta,
				numero: c.numero,
				fecha: fechaArgentina(c.fecha),
				fecha_vencimiento: c.vencimiento ? fechaArgentina(c.vencimiento) : null,
				...c.montos,
				total: c.total,
				categoria: 'otros',
				descripcion: c.descripcion,
				saldo_inicial: true,
				pagado_previo: c.pagado_previo
			});
		}

		for (const c of plan.chequesTerceros) {
			await insertar('cheques', {
				tipo: 'tercero',
				electronico: c.electronico,
				banco: c.banco,
				numero: c.numero,
				librador: c.librador,
				cuit_librador: c.cuit_librador,
				fecha_emision: c.emision ? fechaArgentina(c.emision) : null,
				fecha_pago: fechaArgentina(c.pago),
				importe: c.importe,
				estado: 'en_cartera',
				fecha_estado: fechaArgentina(corte),
				contacto_id: c.contacto_id,
				observaciones: `${MARCA} (interno ${c.interno})`
			});
		}

		for (const c of plan.cuentas) {
			const { rows } = await cliente.query(`select id from cuentas_fondos where nombre = $1`, [
				c.nombre
			]);
			c.id =
				rows[0]?.id ??
				(await insertar('cuentas_fondos', {
					nombre: c.nombre,
					tipo: c.tipo,
					banco: c.tipo === 'banco' ? (c.banco ?? null) : null
				}));
			if (c.saldo) {
				await insertar('movimientos_fondos', {
					cuenta_id: c.id,
					fecha: fechaArgentina(corte),
					importe: c.saldo,
					tipo: 'ajuste',
					descripcion: 'Saldo inicial según resumen',
					conciliado: true,
					fecha_conciliacion: fechaArgentina(corte)
				});
			}
		}

		for (const c of plan.chequesPropios) {
			const chequeId = await insertar('cheques', {
				tipo: 'propio',
				electronico: c.electronico,
				banco: c.cuenta.banco || c.cuenta.nombre,
				numero: c.numero,
				librador: 'Manager',
				fecha_emision: c.emision ? fechaArgentina(c.emision) : null,
				fecha_pago: fechaArgentina(c.pago),
				importe: c.importe,
				estado: 'emitido',
				fecha_estado: c.emision ? fechaArgentina(c.emision) : fechaArgentina(corte),
				proveedor_id: c.proveedor?.proveedor_id ?? null,
				cuenta_id: c.cuenta.id,
				observaciones: `${MARCA}${c.beneficiario ? ` · ${c.beneficiario}` : ''}`
			});
			await insertar('movimientos_fondos', {
				cuenta_id: c.cuenta.id,
				fecha: fechaArgentina(c.pago),
				importe: -c.importe,
				tipo: 'pago',
				descripcion: `Cheque propio N° ${c.numero}${c.beneficiario ? ` · ${c.beneficiario}` : ''} · ${MARCA}`,
				cheque_id: chequeId,
				conciliado: false
			});
		}

		await cliente.query('commit');
	} catch (error) {
		await cliente.query('rollback');
		throw error;
	} finally {
		cliente.release();
	}
}

const tabla = leerExport(
	opciones.export,
	opciones.reload ?? path.join(opciones.export, 'reload.sql')
);

if (opciones['plantilla-saldos']) {
	const plantilla = {
		fecha: corte,
		cuentas: [...cuentasManager(tabla), { nombre: 'Caja', tipo: 'caja', saldo: null }]
	};
	fs.writeFileSync(opciones['plantilla-saldos'], `${JSON.stringify(plantilla, null, '\t')}\n`);
	console.log(`[manager] Plantilla de saldos en ${opciones['plantilla-saldos']}`);
	process.exit(0);
}

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL es obligatorio');
if (opciones.aplicar && !opciones.saldos) {
	console.error('[manager] Para aplicar hace falta --saldos con los saldos de las cuentas');
	process.exit(1);
}

const saldos = opciones.saldos ? JSON.parse(fs.readFileSync(opciones.saldos, 'utf8')) : null;
if (saldos && saldos.fecha !== corte) {
	console.error(`[manager] El archivo de saldos es del ${saldos.fecha}, no del ${corte}`);
	process.exit(1);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
	const sistema = await datosSistema(pool);
	const plan = armarPlan(tabla, sistema, saldos);
	const revision = opciones.revision ?? `revision-manager-${corte}.xlsx`;
	escribirRevision(plan, revision);
	console.log(`[manager] Proveedores: ${plan.proveedores.length}`);
	console.log(
		`[manager] Compras pendientes: ${plan.comprobantes.length} por ${suma(plan.comprobantes, 'pendiente')}`
	);
	console.log(
		`[manager] Cheques en cartera: ${plan.chequesTerceros.length} por ${suma(plan.chequesTerceros, 'importe')}`
	);
	console.log(
		`[manager] Cheques propios sin debitar: ${plan.chequesPropios.length} por ${suma(plan.chequesPropios, 'importe')}`
	);
	console.log(`[manager] Avisos: ${plan.avisos.length} · No importado: ${plan.noImportado.length}`);
	console.log(`[manager] Revisión en ${revision}`);
	if (opciones.aplicar) {
		if (sistema.yaImportado) throw new Error('Los saldos de Manager ya se importaron en esta base');
		await aplicar(pool, plan);
		console.log('[manager] Importación aplicada.');
	} else {
		console.log('[manager] Prueba sin cambios. Agregá --aplicar para importar.');
	}
} catch (error) {
	console.error(`[manager] ${error.message}`);
	process.exitCode = 1;
} finally {
	await pool.end();
}
