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
		desde: { type: 'string', default: '2026-10-20' },
		aplicar: { type: 'boolean', default: false }
	}
});

if (!opciones.export) {
	console.error(
		'Uso: node scripts/importar-manager-ventas.mjs --export <carpeta> [--reload <reload.sql>] [--revision revision.xlsx] [--desde 2026-10-20] [--aplicar]'
	);
	process.exit(1);
}

const DIAS_COINCIDENCIA = 5;
const HOY = new Date().toISOString().slice(0, 10);
const NUMERO_RECIBO_EXTERNO = 800000;
const CAMBIO_MINIMO = 1300;
const CAMBIO_MAXIMO = 1800;

const numero = (valor) => (valor ? Number(valor) : 0);
const redondear = (valor) => Math.round(valor * 100) / 100;
const digitos = (valor) => (valor ?? '').replace(/\D/g, '');
const limpiar = (valor) => (valor ?? '').replace(/\s+/g, ' ').trim();
const entero = (valor) => Number.parseInt(valor, 10) || 0;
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

const CONDICION_IVA = {
	RI: 'responsable_inscripto',
	MNT: 'monotributo',
	EX: 'exento',
	CF: 'consumidor_final',
	NR: 'no_inscripto',
	EXP: 'exento'
};

const POR_CODIGO_ARCA = {
	1: 'FA',
	2: 'NDA',
	3: 'NCA',
	6: 'FB',
	7: 'NDB',
	8: 'NCB',
	19: 'FE',
	20: 'NDE',
	21: 'NCE',
	51: 'FM',
	52: 'NDM',
	53: 'NCM',
	201: 'FCEA',
	202: 'NDCEA',
	203: 'NCCEA'
};

function tipoVenta(transaccion, letra, codigoArca, credito) {
	if (['OD', 'SI', 'RC'].includes(transaccion)) return 'DI';
	const porCodigo = POR_CODIGO_ARCA[entero(codigoArca)];
	if (porCodigo && porCodigo.startsWith('NC') === credito) return porCodigo;
	if (transaccion === 'FE') return 'FE';
	if (transaccion === 'NE') return 'NCE';
	if (transaccion === 'CF') return 'FCEA';
	const sufijo = ['A', 'B', 'M'].includes(letra) ? letra : 'A';
	if (credito) return `NC${sufijo}`;
	if (transaccion === 'ND') return `ND${sufijo}`;
	return `F${sufijo}`;
}

const ALICUOTAS = [
	['21', 0.21],
	['10.5', 0.105],
	['27', 0.27]
];

function lineasVenta(ficha, total, descripcion) {
	let neto = numero(ficha?.totalneto);
	let iva = numero(ficha?.iva_discriminado) + numero(ficha?.iva_no_discriminado);
	const suma = neto + iva + numero(ficha?.operacionesexentas);
	if (!suma) {
		neto = 0;
		iva = 0;
	} else if (Math.abs(suma - total) / total > 0.01) {
		neto *= total / suma;
		iva *= total / suma;
	}
	const tasa = neto ? iva / neto : 0;
	const [alicuota, valorTasa] = ALICUOTAS.reduce((mejor, actual) =>
		Math.abs(actual[1] - tasa) < Math.abs(mejor[1] - tasa) ? actual : mejor
	);
	const lineas = [];
	let netoGravado = redondear(neto);
	let ivaFinal = redondear(netoGravado * valorTasa);
	if (netoGravado > 0 && tasa > 0.01) {
		lineas.push({ alicuota, importe: netoGravado });
	} else {
		netoGravado = 0;
		ivaFinal = 0;
	}
	let exentoFinal = redondear(total - netoGravado - ivaFinal);
	if (exentoFinal < 0) {
		netoGravado = redondear(netoGravado + exentoFinal / (1 + valorTasa));
		ivaFinal = redondear(total - netoGravado);
		exentoFinal = 0;
		lineas[0].importe = netoGravado;
	}
	if (exentoFinal > 0) lineas.push({ alicuota: 'exento', importe: exentoFinal });
	return {
		lineas: lineas.map((l, i) => ({
			orden: i + 1,
			descripcion: descripcion || 'Según comprobante de Manager',
			cantidad: 1,
			precio_unitario: l.importe,
			alicuota: l.alicuota,
			importe: l.importe
		})),
		montos: {
			neto_gravado: netoGravado,
			iva: ivaFinal,
			exento: exentoFinal,
			no_gravado: 0
		}
	};
}

function medioRecibo(descripcion) {
	const d = descripcion.toLowerCase();
	if (d.includes('ganancias')) return { tipo: 'retencion', impuesto: 'ganancias' };
	if (d.includes('retencion de iva') || d.includes('retención de iva'))
		return { tipo: 'retencion', impuesto: 'iva' };
	if (d.includes('iibb') || d.includes('dri')) return { tipo: 'retencion', impuesto: 'iibb' };
	if (d.includes('suss')) return { tipo: 'retencion', impuesto: 'suss' };
	if (d.includes('caja') || d.includes('moneda extranjera')) return { tipo: 'efectivo' };
	if (d.includes('valores')) return { tipo: 'cheque' };
	return { tipo: 'transferencia' };
}

async function datosSistema(pool) {
	const [contactos, facturas, recibos, pedidos, pagos] = await Promise.all([
		pool.query(
			`select id, razon_social, cuit, condicion_iva, calle, ciudad, provincia from contactos order by historico, id`
		),
		pool.query(`select id, origen_externo, tipo, punto_venta, numero from facturas`),
		pool.query(
			`select id, origen_externo, numero, contacto_id, total, fecha::date::text fecha, moneda, anulado, coalesce((to_jsonb(recibos) ->> 'ajuste')::boolean, false) ajuste from recibos`
		),
		pool.query(`
			select p.id, p.contacto_id, p.numero_pedido, p.fecha_pedido, p.moneda, p.precio_total
			from pedidos p join estados e on e.id = p.estado_id
			where not p.historico and e.slug <> 'cancelado'`),
		pool.query(`
			select g.id, g.pedido_id, g.monto, g.moneda, g.recibo, g.recibo_id, g.fecha_pago
			from pagos g join pedidos p on p.id = g.pedido_id where not p.historico`)
	]);
	return {
		contactos: contactos.rows,
		facturas: facturas.rows,
		recibos: recibos.rows,
		pedidos: pedidos.rows,
		pagos: pagos.rows
	};
}

function armarPlan(tabla, sistema) {
	const avisos = [];
	const porCuit = new Map();
	const porNombre = new Map();
	const contactoPorId = new Map(sistema.contactos.map((c) => [c.id, c]));
	for (const c of sistema.contactos) {
		const cuit = digitos(c.cuit);
		if (cuit.length === 11 && !porCuit.has(cuit)) porCuit.set(cuit, c.id);
		const nombre = normalizarNombre(c.razon_social);
		if (nombre && !porNombre.has(nombre)) porNombre.set(nombre, c.id);
	}
	const clientesManager = new Map(tabla('clientes').map((c) => [c.codigo, c]));
	const contactoDe = new Map();
	for (const c of clientesManager.values()) {
		const cuit = digitos(c.cuit);
		contactoDe.set(
			c.codigo,
			(cuit.length === 11 ? porCuit.get(cuit) : undefined) ??
				porNombre.get(normalizarNombre(c.razon_social)) ??
				null
		);
	}

	const origenesFactura = new Map(
		sistema.facturas.filter((f) => f.origen_externo).map((f) => [f.origen_externo, f.id])
	);
	const origenesRecibo = new Map(
		sistema.recibos.filter((r) => r.origen_externo).map((r) => [r.origen_externo, r.id])
	);
	const clavesFactura = new Set(
		sistema.facturas.map((f) => `${f.tipo}|${f.punto_venta}|${f.numero}`)
	);
	const recibosAMano = sistema.recibos.filter(
		(r) => !r.origen_externo && !r.anulado && !r.ajuste && r.moneda === 'ARS'
	);
	const adoptados = [];
	const numerosRecibo = new Set(sistema.recibos.map((r) => Number(r.numero)));
	let siguienteExterno =
		Math.max(
			NUMERO_RECIBO_EXTERNO,
			...sistema.recibos.map((r) => Number(r.numero)).filter((n) => n > NUMERO_RECIBO_EXTERNO)
		) + 1;
	let siguienteInterno = 1;

	const ventas = new Map(
		tabla('ven_ventas').map((v) => [
			`${v.transaccion}|${v.tipocomprobante}|${v.ptodeventa}|${v.nrotransaccion}`,
			v
		])
	);
	const detallesVenta = new Map();
	for (const d of tabla('ven_detalle_ventas')) {
		const clave = `${d.transaccion}|${d.tipocomprobante}|${d.ptodeventa}|${d.nrotransaccion}`;
		const lista = detallesVenta.get(clave) ?? [];
		if (limpiar(d.descripcion)) lista.push(limpiar(d.descripcion));
		detallesVenta.set(clave, lista);
	}
	const vencimientos = new Map(
		tabla('ven_pagos').map((p) => [
			`${p.transaccion}|${p.tipocomprobante}|${p.ptodeventa}|${p.nrotransaccion}`,
			p.fechavencimiento?.slice(0, 10) || null
		])
	);

	const sinContacto = new Map();
	const anotarSinContacto = (codigo, importe) =>
		sinContacto.set(codigo, redondear((sinContacto.get(codigo) ?? 0) + importe));

	const comprobantes = [];
	const comprobantePorClave = new Map();
	const recibosPlan = [];
	const reciboPorClave = new Map();
	const movimientos = tabla('ven_cuentas_corrientes')
		.filter((m) => m.activo === 'S')
		.sort((a, b) => a.fecha.localeCompare(b.fecha));

	const recibosManager = new Map();
	for (const r of tabla('ven_recibos')) {
		const clave = `${r.ptodeventa}|${r.nro}|${r.cliente}`;
		const lista = recibosManager.get(clave) ?? [];
		lista.push(r);
		recibosManager.set(clave, lista);
	}

	for (const m of movimientos) {
		const importe = redondear(numero(m.importe));
		if (!importe) continue;
		const contacto_id = contactoDe.get(m.cliente);
		if (!contacto_id) {
			anotarSinContacto(m.cliente, -importe);
			continue;
		}
		if (m.transaccion === 'RC' && importe > 0) {
			const candidatos = recibosManager.get(`${m.ptoventa}|${m.nro}|${m.cliente}`) ?? [];
			const ficha =
				candidatos.find((r) => r.activo === 'S' && Math.abs(numero(r.importe) - importe) < 0.02) ??
				candidatos.find((r) => r.activo === 'S') ??
				candidatos[0];
			const claveRecibo = ficha
				? `${ficha.tipo_recibo}|${ficha.ptodeventa}|${ficha.nro}`
				: `R|${m.ptoventa}|${m.nro}`;
			const origen = `manager:recibo:${claveRecibo.replaceAll('|', '-')}`;
			if (reciboPorClave.has(claveRecibo)) {
				avisos.push(`Recibo ${claveRecibo} repetido en la cuenta, se suma`);
				const previo = reciboPorClave.get(claveRecibo);
				previo.total = redondear(previo.total + importe);
				previo.disponible = redondear(previo.disponible + importe);
				continue;
			}
			let nro = entero(m.nro);
			const manual = origenesRecibo.has(origen)
				? -1
				: recibosAMano.findIndex(
						(x) =>
							x.contacto_id === contacto_id &&
							Math.abs(Number(x.total) - importe) < 0.02 &&
							Math.abs(new Date(x.fecha) - new Date(m.fecha.slice(0, 10))) <=
								DIAS_COINCIDENCIA * 86_400_000
					);
			const aMano = manual >= 0 ? recibosAMano.splice(manual, 1)[0] : null;
			if (aMano) {
				adoptados.push({ id: aMano.id, origen });
				avisos.push(
					`Recibo ${claveRecibo}: ya estaba cargado a mano (R-${aMano.numero}), se usa ese; revisar a qué facturas está imputado`
				);
				nro = Number(aMano.numero);
			} else if (!origenesRecibo.has(origen)) {
				if (!nro || numerosRecibo.has(nro) || nro >= NUMERO_RECIBO_EXTERNO) {
					nro = siguienteExterno++;
				}
				numerosRecibo.add(nro);
			}
			const recibo = {
				origen,
				existente: origenesRecibo.get(origen) ?? aMano?.id ?? null,
				clave: claveRecibo,
				numero: nro,
				contacto_id,
				cliente: m.cliente,
				fecha: m.fecha.slice(0, 10),
				total: importe,
				disponible: importe,
				comprobante_externo: `RC ${ficha?.tipo_recibo ?? 'R'} ${m.ptoventa}-${m.nro}`,
				imputaciones: [],
				pagos: []
			};
			recibosPlan.push(recibo);
			reciboPorClave.set(claveRecibo, recibo);
			continue;
		}
		const credito = importe > 0;
		const clave = `${m.transaccion}|${m.tipocomprobante}|${m.ptoventa}|${m.nro}`;
		const ficha = ventas.get(clave);
		const tipo = tipoVenta(m.transaccion, m.tipocomprobante, ficha?.cod_cpbte_afip, credito);
		const origen = `manager:venta:${clave.replaceAll('|', '-')}`;
		if (comprobantePorClave.has(clave)) {
			avisos.push(`Comprobante ${clave} repetido en la cuenta, se ignora`);
			continue;
		}
		const total = Math.abs(importe);
		let punto_venta = entero(m.ptoventa);
		let nro = entero(m.nro);
		if (tipo === 'DI') {
			punto_venta = 0;
			nro = siguienteInterno++;
		}
		const claveNumero = `${tipo}|${punto_venta}|${nro}`;
		if (!origenesFactura.has(origen)) {
			while (clavesFactura.has(`${tipo}|${punto_venta}|${nro}`) && tipo === 'DI') {
				nro = siguienteInterno++;
			}
			if (clavesFactura.has(`${tipo}|${punto_venta}|${nro}`)) {
				avisos.push(`${clave}: el número ${claveNumero} ya existe, no se importa`);
				continue;
			}
			clavesFactura.add(`${tipo}|${punto_venta}|${nro}`);
		}
		const contado = m.tipodepago === 'CTDO';
		const contacto = contactoPorId.get(contacto_id);
		const clienteManager = clientesManager.get(m.cliente);
		const cuit = digitos(clienteManager?.cuit) || digitos(contacto?.cuit);
		const descripcion = (detallesVenta.get(clave) ?? []).slice(0, 4).join(' · ').slice(0, 300);
		const { lineas, montos } = lineasVenta(ficha, total, descripcion);
		const comprobante = {
			origen,
			existente: origenesFactura.get(origen) ?? null,
			clave,
			contacto_id,
			cliente: m.cliente,
			tipo,
			credito,
			punto_venta,
			numero: nro,
			fecha: m.fecha.slice(0, 10),
			vencimiento: contado ? null : (vencimientos.get(clave) ?? null),
			total,
			cobrado_previo: contado ? total : 0,
			imputado: 0,
			montos,
			lineas,
			receptor_razon_social: limpiar(clienteManager?.razon_social) || contacto?.razon_social,
			receptor_documento_tipo: cuit.length === 11 ? 80 : 99,
			receptor_documento: cuit.length === 11 ? cuit : '0',
			receptor_condicion_iva:
				CONDICION_IVA[ficha?.situacioniva] ?? contacto?.condicion_iva ?? 'consumidor_final',
			condicion_venta: contado ? 'contado' : 'cuenta_corriente',
			cotizacion_usd: m.cod_moneda === '2' ? numero(m.paridad_moneda) || null : null,
			cae: limpiar(ficha?.cai) || 'MANAGER',
			cae_vencimiento: ficha?.vencim_cai ? ficha.vencim_cai.slice(0, 10) : null,
			observaciones: `Manager: ${m.transaccion} ${m.tipocomprobante} ${m.ptoventa}-${m.nro}`,
			usd: ficha ? numero(ficha.total_moneda_extranjera) : 0,
			pedido_id: null
		};
		comprobantes.push(comprobante);
		comprobantePorClave.set(clave, comprobante);
	}

	const desde = opciones.desde;
	const pedidosPorContacto = new Map();
	for (const p of sistema.pedidos) {
		const lista = pedidosPorContacto.get(p.contacto_id) ?? [];
		lista.push({ ...p, total: Number(p.precio_total ?? 0), usado: false });
		pedidosPorContacto.set(p.contacto_id, lista);
	}
	const vinculos = [];
	for (const c of comprobantes) {
		if (c.credito || c.tipo === 'DI' || c.fecha < desde) continue;
		const candidatos = (pedidosPorContacto.get(c.contacto_id) ?? []).filter(
			(p) => !p.usado && p.total > 0
		);
		let mejor = null;
		for (const p of candidatos) {
			const cambio = p.moneda === 'USD' ? c.total / p.total : 1;
			const valido =
				p.moneda === 'USD'
					? cambio >= CAMBIO_MINIMO && cambio <= CAMBIO_MAXIMO
					: Math.abs(c.total - p.total) / p.total < 0.02;
			if (!valido) continue;
			const distancia = Math.abs(
				new Date(p.fecha_pedido).getTime() - fechaArgentina(c.fecha).getTime()
			);
			if (!mejor || distancia < mejor.distancia) mejor = { pedido: p, cambio, distancia };
		}
		if (mejor) {
			mejor.pedido.usado = true;
			c.pedido_id = mejor.pedido.id;
			c.pedido = mejor.pedido;
			c.cambio = mejor.cambio;
			vinculos.push({
				Comprobante: c.observaciones,
				Fecha: c.fecha,
				Importe: c.total,
				Pedido: mejor.pedido.numero_pedido,
				'Total pedido': mejor.pedido.total,
				Moneda: mejor.pedido.moneda,
				'Cambio implícito': redondear(mejor.cambio)
			});
		}
	}
	const pendientesRevision = [];
	for (const [contacto_id, lista] of pedidosPorContacto) {
		const enManager = comprobantes.filter(
			(c) => c.contacto_id === contacto_id && c.fecha >= desde && !c.pedido_id && !c.credito
		);
		if (!enManager.length) continue;
		for (const c of enManager) {
			pendientesRevision.push({
				Cliente: contactoPorId.get(contacto_id)?.razon_social,
				Comprobante: c.observaciones,
				Fecha: c.fecha,
				Importe: c.total,
				'Pedidos del cliente': lista
					.map((p) => `${p.numero_pedido} ${p.moneda} ${p.total}`)
					.join(', ')
			});
		}
	}

	const pagosPorPedido = new Map();
	for (const p of sistema.pagos) {
		const lista = pagosPorPedido.get(p.pedido_id) ?? [];
		lista.push({ ...p, monto: Number(p.monto), usado: Boolean(p.recibo_id) });
		pagosPorPedido.set(p.pedido_id, lista);
	}

	const estadisticas = { recortadas: 0, porAntiguedad: 0, pagosVinculados: 0, pagosNuevos: 0 };
	const saldo = (c) => redondear(c.total - c.cobrado_previo - c.imputado);
	const imputar = (recibo, comprobante, importe) => {
		const posible = redondear(Math.min(importe, saldo(comprobante)));
		if (posible < importe - 0.01) estadisticas.recortadas++;
		if (posible <= 0) return 0;
		if (comprobante.pedido_id && !comprobante.credito) {
			const existentes = pagosPorPedido.get(comprobante.pedido_id) ?? [];
			const coincide = existentes.find(
				(p) => !p.usado && p.moneda === 'ARS' && Math.abs(p.monto - posible) < 1
			);
			if (coincide) {
				coincide.usado = true;
				recibo.pagos.push({ existente: coincide.id, monto: posible });
				if (!recibo.existente) estadisticas.pagosVinculados++;
			} else {
				recibo.pagos.push({
					pedido_id: comprobante.pedido_id,
					monto: posible,
					moneda_pedido: comprobante.pedido.moneda,
					cambio: comprobante.cambio
				});
				if (!recibo.existente) estadisticas.pagosNuevos++;
			}
		} else {
			const previa = recibo.imputaciones.find((i) => i.comprobante === comprobante);
			if (previa) previa.importe = redondear(previa.importe + posible);
			else recibo.imputaciones.push({ comprobante, importe: posible });
		}
		comprobante.imputado = redondear(comprobante.imputado + posible);
		recibo.disponible = redondear(recibo.disponible + (comprobante.credito ? posible : -posible));
		return posible;
	};

	const detalleRecibos = new Map();
	for (const d of tabla('ven_detalle_recibos')) {
		const clave = `${d.tipo_recibo}|${d.ptodeventa_recibo}|${d.nrorecibo}`;
		const lista = detalleRecibos.get(clave) ?? [];
		lista.push(d);
		detalleRecibos.set(clave, lista);
	}
	for (const recibo of recibosPlan) {
		const filas = detalleRecibos.get(recibo.clave) ?? [];
		const claveDe = (d) =>
			`${d.transaccion}|${d.tipocomprobante}|${d.ptodeventa}|${d.nrotransaccion}`;
		for (const d of filas.filter((d) => d.transaccion !== 'AD' && numero(d.monto_pagado) < 0)) {
			const c = comprobantePorClave.get(claveDe(d));
			if (c?.credito && !c.cobrado_previo && c.contacto_id === recibo.contacto_id) {
				imputar(recibo, c, redondear(-numero(d.monto_pagado)));
			}
		}
		const fuentes = [
			recibo,
			...filas
				.filter((d) => d.transaccion === 'AD')
				.map((d) => reciboPorClave.get(`C|${d.ptodeventa}|${d.nrotransaccion}`))
				.filter((r) => r && r.contacto_id === recibo.contacto_id)
		];
		for (const d of filas.filter((d) => d.transaccion !== 'AD' && numero(d.monto_pagado) > 0)) {
			const c = comprobantePorClave.get(claveDe(d));
			if (!c || c.credito || c.cobrado_previo || c.contacto_id !== recibo.contacto_id) continue;
			let restante = redondear(numero(d.monto_pagado));
			for (const fuente of fuentes) {
				if (restante <= 0) break;
				const usar = redondear(Math.min(restante, fuente.disponible));
				if (usar <= 0) continue;
				restante = redondear(restante - imputar(fuente, c, usar));
			}
		}
	}

	const porContacto = new Map();
	const grupo = (id) => {
		if (!porContacto.has(id)) porContacto.set(id, { comprobantes: [], recibos: [] });
		return porContacto.get(id);
	};
	for (const c of comprobantes) grupo(c.contacto_id).comprobantes.push(c);
	for (const r of recibosPlan) grupo(r.contacto_id).recibos.push(r);
	const antes = recibosPlan.reduce((s, r) => s + r.imputaciones.length + r.pagos.length, 0);
	for (const g of porContacto.values()) {
		const debitos = g.comprobantes
			.filter((c) => !c.credito && !c.existente && !c.pedido_id)
			.sort((a, b) => a.fecha.localeCompare(b.fecha));
		const siguiente = () => debitos.find((c) => saldo(c) > 0.009);
		for (const recibo of g.recibos) {
			if (recibo.existente) continue;
			let debito;
			while (recibo.disponible > 0.009 && (debito = siguiente())) {
				imputar(recibo, debito, Math.min(recibo.disponible, saldo(debito)));
			}
		}
		const destino = g.recibos.filter((r) => !r.existente).at(-1);
		if (!destino) continue;
		for (const credito of g.comprobantes.filter((c) => c.credito && !c.existente)) {
			let debito;
			while (saldo(credito) > 0.009 && (debito = siguiente())) {
				const importe = redondear(Math.min(saldo(credito), saldo(debito)));
				imputar(destino, credito, importe);
				imputar(destino, debito, importe);
			}
		}
	}
	estadisticas.porAntiguedad =
		recibosPlan.reduce((s, r) => s + r.imputaciones.length + r.pagos.length, 0) - antes;

	const formas = new Map(tabla('forma_de_pago').map((f) => [f.codigo, limpiar(f.descripcion)]));
	const mediosManager = new Map();
	for (const f of tabla('ven_detalle_pagos_recibo')) {
		const clave = `${f.tipo_recibo}|${f.ptodeventa}|${f.nro}`;
		const lista = mediosManager.get(clave) ?? [];
		lista.push(f);
		mediosManager.set(clave, lista);
	}
	for (const recibo of recibosPlan) {
		const medios = [];
		for (const f of mediosManager.get(recibo.clave) ?? []) {
			const importe = redondear(numero(f.monto));
			if (importe <= 0) continue;
			const forma = formas.get(f.formadepago) ?? `Forma ${f.formadepago}`;
			medios.push({ ...medioRecibo(forma), importe, detalle: forma });
		}
		const diferencia = redondear(recibo.total - medios.reduce((s, m) => s + m.importe, 0));
		if (diferencia > 0.009) {
			medios.push({
				tipo: 'transferencia',
				importe: diferencia,
				detalle: 'Sin detalle en Manager'
			});
		} else if (diferencia < -0.009) {
			let resto = -diferencia;
			for (const medio of [...medios].reverse()) {
				const quita = Math.min(resto, medio.importe - 0.01);
				medio.importe = redondear(medio.importe - quita);
				resto = redondear(resto - quita);
				if (resto <= 0) break;
			}
		}
		recibo.medios = medios.filter((m) => m.importe > 0);
	}

	for (const [codigo, importe] of sinContacto) {
		const c = clientesManager.get(codigo);
		avisos.push(
			`Cliente Manager ${codigo} ${limpiar(c?.razon_social)} no está en el sistema: ${importe}`
		);
	}

	const esperado = new Map();
	for (const c of clientesManager.values()) {
		const id = contactoDe.get(c.codigo);
		if (id) esperado.set(id, redondear((esperado.get(id) ?? 0) - numero(c.saldo_cc)));
	}
	const calculado = new Map();
	const sumar = (id, v) => calculado.set(id, redondear((calculado.get(id) ?? 0) + v));
	for (const c of comprobantes) {
		if (c.pedido_id && !c.credito) {
			sumar(c.contacto_id, saldo(c));
			continue;
		}
		sumar(c.contacto_id, c.credito ? -saldo(c) : saldo(c));
	}
	for (const r of recibosPlan) sumar(r.contacto_id, -r.disponible);
	const diferencias = [];
	for (const [id, valor] of esperado) {
		const nuestro = calculado.get(id) ?? 0;
		if (Math.abs(nuestro - valor) >= 0.05) {
			diferencias.push({
				Cliente: contactoPorId.get(id)?.razon_social,
				Manager: valor,
				Importado: nuestro
			});
		}
	}

	return {
		comprobantes,
		recibos: recibosPlan,
		adoptados,
		avisos,
		estadisticas,
		diferencias,
		vinculos,
		pendientesRevision,
		esperado,
		calculado
	};
}

function resumen(plan) {
	const nuevos = plan.comprobantes.filter((c) => !c.existente);
	const recibosNuevos = plan.recibos.filter((r) => !r.existente);
	return {
		'Comprobantes de venta': plan.comprobantes.length,
		'Comprobantes nuevos': nuevos.length,
		'De contado (ya cobrados)': nuevos.filter((c) => c.cobrado_previo).length,
		'Notas de crédito': nuevos.filter((c) => c.credito).length,
		'Vinculados a pedidos': nuevos.filter((c) => c.pedido_id).length,
		Recibos: plan.recibos.length,
		'Recibos nuevos': recibosNuevos.length,
		'Cargados a mano que coinciden': plan.adoptados.length,
		'Imputaciones a facturas': recibosNuevos.reduce((s, r) => s + r.imputaciones.length, 0),
		'Pagos de pedidos vinculados': plan.estadisticas.pagosVinculados,
		'Pagos de pedidos nuevos': plan.estadisticas.pagosNuevos,
		'Imputaciones recortadas': plan.estadisticas.recortadas,
		'Imputaciones por antigüedad': plan.estadisticas.porAntiguedad,
		'Deuda neta según Manager': redondear([...plan.esperado.values()].reduce((s, v) => s + v, 0)),
		'Deuda neta importada': redondear([...plan.calculado.values()].reduce((s, v) => s + v, 0)),
		'Clientes con saldo distinto a Manager': plan.diferencias.length,
		'Para revisar (cliente con pedidos)': plan.pendientesRevision.length,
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
	hoja('Vinculadas a pedidos', plan.vinculos);
	hoja('Para revisar', plan.pendientesRevision);
	hoja('Diferencias de saldo', plan.diferencias);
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
		for (const { id, origen } of plan.adoptados) {
			await cliente.query(
				'update recibos set origen_externo = $1 where id = $2 and origen_externo is null',
				[origen, id]
			);
		}
		for (const c of plan.comprobantes) {
			if (c.existente) {
				c.id = c.existente;
				continue;
			}
			c.id = await insertar('facturas', {
				tipo: c.tipo,
				punto_venta: c.punto_venta,
				numero: c.numero,
				fecha: fechaArgentina(c.fecha),
				fecha_vencimiento_pago: c.vencimiento ? fechaArgentina(c.vencimiento) : null,
				contacto_id: c.contacto_id,
				pedido_id: c.pedido_id,
				receptor_razon_social: c.receptor_razon_social,
				receptor_documento_tipo: c.receptor_documento_tipo,
				receptor_documento: c.receptor_documento,
				receptor_condicion_iva: c.receptor_condicion_iva,
				condicion_venta: c.condicion_venta,
				precios_con_iva: false,
				cotizacion_usd: c.cotizacion_usd,
				...c.montos,
				total: c.total,
				observaciones: c.observaciones,
				estado: 'autorizada',
				cae: c.cae,
				cae_vencimiento: c.cae_vencimiento ? fechaArgentina(c.cae_vencimiento) : null,
				cobrado_previo: c.cobrado_previo,
				origen_externo: c.origen
			});
			for (const linea of c.lineas) {
				await insertar('factura_lineas', { factura_id: c.id, ...linea });
			}
		}
		for (const r of plan.recibos) {
			if (r.existente) continue;
			const id = await insertar('recibos', {
				numero: r.numero,
				contacto_id: r.contacto_id,
				fecha: fechaArgentina(r.fecha),
				moneda: 'ARS',
				total: r.total,
				comprobante_externo: r.comprobante_externo,
				observaciones: 'Importado de Manager',
				origen_externo: r.origen
			});
			for (const m of r.medios) {
				await insertar('recibo_medios', {
					recibo_id: id,
					tipo: m.tipo,
					importe: m.importe,
					impuesto: m.impuesto ?? null,
					detalle: m.detalle
				});
			}
			for (const i of r.imputaciones) {
				await insertar('recibo_imputaciones', {
					recibo_id: id,
					factura_id: i.comprobante.id,
					importe: i.importe
				});
			}
			for (const p of r.pagos) {
				if (p.existente) {
					await cliente.query('update pagos set recibo_id = $1 where id = $2', [id, p.existente]);
					continue;
				}
				const usd = p.moneda_pedido === 'USD';
				await insertar('pagos', {
					pedido_id: p.pedido_id,
					monto: p.monto,
					moneda: 'ARS',
					tipo_cambio: usd ? redondear(p.cambio) : null,
					monto_aplicado: usd ? redondear(p.monto / p.cambio) : p.monto,
					recibo: r.comprobante_externo,
					recibo_id: id,
					fecha_pago: fechaArgentina(r.fecha),
					metodo_pago: 'manager'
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
	const revision = opciones.revision ?? `revision-manager-ventas-${HOY}.xlsx`;
	escribirRevision(plan, revision);
	for (const [concepto, valor] of Object.entries(resumen(plan))) {
		console.log(`[manager] ${concepto}: ${valor}`);
	}
	console.log(`[manager] Revisión en ${revision}`);
	if (opciones.aplicar) {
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
