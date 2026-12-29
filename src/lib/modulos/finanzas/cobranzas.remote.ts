import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { condicionPeriodo, direction, ordenSegun } from '#lib/server/listados.ts';
import { ORDEN_RECIBOS, TIPOS_MEDIO } from './tipos';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import {
	cheques,
	contactos,
	cuentas_fondos,
	estados,
	facturas,
	pagos,
	pedidos,
	recibo_imputaciones,
	recibo_medios,
	recibos,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { avisarPago } from '#lib/modulos/pedidos/avisos.server.ts';
import { getHistorialPedido, getPedidoById } from '#lib/modulos/pedidos/pedidos.remote.ts';
import { getPagosByPedido } from '#lib/modulos/pedidos/facturacion.remote.ts';
import {
	ANTIGUEDADES,
	ENTREGAS,
	esCreditoVenta,
	facturasConSaldo,
	pagadoDelPedido,
	pedidoCobrable,
	pedidosConSaldo,
	pendientesDeClientes,
	cuentasDeClientes,
	imputadoRecibo,
	pendientesPorCliente,
	crearReciboTx,
	darDeBajaSaldoTx,
	imputarReciboTx,
	anularReciboTx
} from './cobranzas.server';
import { AnularSchema, BajaSaldoSchema, ImputarSchema, ReciboSchema } from './cobranzas.schema';
import {
	getCuentas,
	getMovimientos,
	getResumenCheques,
	getUltimosMovimientos
} from './tesoreria.remote';
import { formatearFactura, formatearRecibo, type TipoFactura } from './tipos';
import { ref } from './sql.server';

const LIMITE_SELECTOR = 500;

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');

export const getClientes = query(
	v.object({ busqueda: v.optional(v.string(), ''), incluir: v.optional(v.number()) }),
	async ({ busqueda, incluir }) => {
		await requirePermission('finanzas', 'view');
		const termino = busqueda ? `%${busqueda}%` : null;
		const pendientes = await pendientesDeClientes();
		const deudores = [...new Set(pendientes.filter((p) => !p.credito).map((p) => p.contacto_id))];
		const debe = deudores.length ? inArray(contactos.id, deudores) : sql`false`;
		return db
			.select({
				id: contactos.id,
				razon_social: contactos.razon_social,
				cuit: contactos.cuit,
				con_saldo: sql<boolean>`${debe}`
			})
			.from(contactos)
			.where(
				incluir && !busqueda
					? sql`${contactos.id} = ${incluir} or ${contactos.es_cliente}`
					: and(
							eq(contactos.es_cliente, true),
							termino
								? sql`(${contactos.razon_social} ilike ${termino} or ${contactos.cuit} ilike ${termino})`
								: undefined
						)
			)
			.orderBy(
				sql`${contactos.id} = ${incluir ?? 0} desc`,
				sql`${debe} desc`,
				contactos.razon_social
			)
			.limit(LIMITE_SELECTOR);
	}
);

export const getPedidosConSaldo = query(v.number(), async (contactoId) => {
	await requirePermission('finanzas', 'view');
	return pedidosConSaldo(contactoId);
});

export const getFacturasConSaldo = query(v.number(), async (contactoId) => {
	await requirePermission('finanzas', 'view');
	const filas = await facturasConSaldo(contactoId);
	return filas
		.filter((f) => !f.credito)
		.map((f) => ({
			...f,
			codigo: formatearFactura(f.tipo as TipoFactura, f.punto_venta, f.numero)
		}));
});

export const crearRecibo = command(ReciboSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	const resultado = await db.transaction((tx) => crearReciboTx(tx, data, user.id));

	for (const pedido of resultado.pedidos) {
		const imputacion = data.imputaciones.find((i) => i.pedido_id === pedido.id)!;
		await avisarPago(pedido.id, imputacion.importe, data.moneda, user.id);
	}
	await refrescarCobranza(data.contacto_id, resultado.cuentas, resultado.pedidos);
	return { id: resultado.id };
});

export const darDeBajaSaldo = command(BajaSaldoSchema, async (data) => {
	const user = await requirePermission('finanzas', 'delete');
	const afectados = await db.transaction((tx) => darDeBajaSaldoTx(tx, data, user.id));
	await refrescarCobranza(data.contacto_id, [], afectados);
});

export const imputarRecibo = command(ImputarSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const resultado = await db.transaction((tx) => imputarReciboTx(tx, data, user.id));
	await refrescarCobranza(resultado.contacto, [], resultado.pedidos);
	await getRecibo(data.recibo_id).refresh();
});

export const anularRecibo = command(AnularSchema, async (data) => {
	const user = await requirePermission('finanzas', 'delete');
	const resultado = await db.transaction((tx) => anularReciboTx(tx, data, user.id));
	await refrescarCobranza(resultado.contacto, resultado.cuentas, resultado.pedidos);
	await Promise.all([getRecibo(data.recibo_id).refresh(), refrescarCheques()]);
});

const RecibosSchema = v.object({
	busqueda: texto(80),
	contacto_id: v.optional(v.number()),
	medios: v.optional(v.array(v.picklist(TIPOS_MEDIO))),
	sort: v.optional(v.picklist(ORDEN_RECIBOS)),
	monedas: v.optional(v.array(v.picklist(MONEDAS))),
	fecha: v.optional(v.string()),
	direction,
	exportar: v.optional(v.boolean()),
	pagina: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
});

export const getRecibos = query(RecibosSchema, async (filtros) => {
	const { busqueda, contacto_id, pagina } = filtros;
	await requirePermission('finanzas', 'view');
	const limite = filtros.exportar ? 20000 : 50;
	const numero = Number(busqueda.replace(/\D/g, ''));
	const condicion = and(
		contacto_id ? eq(recibos.contacto_id, contacto_id) : undefined,
		busqueda
			? sql`(${contactos.razon_social} ilike ${`%${busqueda}%`} or ${recibos.comprobante_externo} ilike ${`%${busqueda}%`}${numero ? sql` or ${recibos.numero} = ${numero}` : sql``})`
			: undefined,
		filtros.monedas?.length ? inArray(recibos.moneda, filtros.monedas) : undefined,
		filtros.medios?.length
			? sql`exists (select 1 from ${recibo_medios} where ${recibo_medios.recibo_id} = ${recibos.id} and ${inArray(recibo_medios.tipo, filtros.medios)})`
			: undefined,
		condicionPeriodo(recibos.fecha, filtros.fecha)
	);
	const columnasOrden = {
		numero: [recibos.numero],
		fecha: [recibos.fecha],
		cliente: [sql`lower(${contactos.razon_social})`],
		total: [recibos.total]
	};
	const [filas, totales] = await Promise.all([
		db
			.select({
				id: recibos.id,
				numero: recibos.numero,
				fecha: recibos.fecha,
				moneda: recibos.moneda,
				total: recibos.total,
				anulado: recibos.anulado,
				ajuste: recibos.ajuste,
				comprobante_externo: recibos.comprobante_externo,
				cliente: contactos.razon_social,
				contacto_id: recibos.contacto_id,
				imputado: imputadoRecibo,
				medios: sql<
					string[]
				>`coalesce((select array_agg(distinct ${ref(recibo_medios.tipo)}) from ${recibo_medios} where ${ref(recibo_medios.recibo_id)} = ${ref(recibos.id)}), '{}')`
			})
			.from(recibos)
			.innerJoin(contactos, eq(contactos.id, recibos.contacto_id))
			.where(condicion)
			.orderBy(
				...(ordenSegun(columnasOrden, filtros.sort, filtros.direction) ?? []),
				desc(recibos.numero)
			)
			.limit(limite)
			.offset((pagina - 1) * limite),
		db
			.select({
				moneda: recibos.moneda,
				cantidad: sql<number>`count(*)`.mapWith(Number),
				importe:
					sql<number>`coalesce(sum(${recibos.total}) filter (where not ${recibos.anulado} and not ${recibos.ajuste}), 0)`.mapWith(
						Number
					)
			})
			.from(recibos)
			.innerJoin(contactos, eq(contactos.id, recibos.contacto_id))
			.where(condicion)
			.groupBy(recibos.moneda)
			.orderBy(recibos.moneda)
	]);
	const total = totales.reduce((suma, fila) => suma + fila.cantidad, 0);
	return {
		data: filas.map((fila) => ({ ...fila, codigo: formatearRecibo(fila.numero) })),
		total,
		totales,
		paginas: Math.max(1, Math.ceil(total / limite)),
		pagina
	};
});

export const getRecibo = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [recibo] = await db
		.select({
			id: recibos.id,
			numero: recibos.numero,
			fecha: recibos.fecha,
			moneda: recibos.moneda,
			tipo_cambio: recibos.tipo_cambio,
			total: recibos.total,
			comprobante_externo: recibos.comprobante_externo,
			observaciones: recibos.observaciones,
			anulado: recibos.anulado,
			ajuste: recibos.ajuste,
			motivo_anulacion: recibos.motivo_anulacion,
			created_at: recibos.created_at,
			contacto_id: recibos.contacto_id,
			cliente: contactos.razon_social,
			cuit: contactos.cuit,
			usuario: usuarios.username
		})
		.from(recibos)
		.innerJoin(contactos, eq(contactos.id, recibos.contacto_id))
		.leftJoin(usuarios, eq(usuarios.id, recibos.usuario_id))
		.where(eq(recibos.id, id));
	if (!recibo) error(404, 'Recibo no encontrado');
	const [medios, imputaciones, imputacionesFacturas] = await Promise.all([
		db
			.select({
				id: recibo_medios.id,
				tipo: recibo_medios.tipo,
				importe: recibo_medios.importe,
				detalle: recibo_medios.detalle,
				impuesto: recibo_medios.impuesto,
				certificado: recibo_medios.certificado,
				cuenta: cuentas_fondos.nombre,
				cheque: {
					id: cheques.id,
					banco: cheques.banco,
					numero: cheques.numero,
					fecha_pago: cheques.fecha_pago,
					estado: cheques.estado,
					electronico: cheques.electronico,
					librador: cheques.librador
				}
			})
			.from(recibo_medios)
			.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, recibo_medios.cuenta_id))
			.leftJoin(cheques, eq(cheques.id, recibo_medios.cheque_id))
			.where(eq(recibo_medios.recibo_id, id))
			.orderBy(recibo_medios.id),
		db
			.select({
				id: pagos.id,
				pedido_id: pagos.pedido_id,
				pedido: pedidos.numero_pedido,
				monto: pagos.monto,
				monto_aplicado: pagos.monto_aplicado,
				moneda_pedido: pedidos.moneda
			})
			.from(pagos)
			.innerJoin(pedidos, eq(pedidos.id, pagos.pedido_id))
			.where(eq(pagos.recibo_id, id))
			.orderBy(pagos.id),
		db
			.select({
				id: recibo_imputaciones.id,
				factura_id: facturas.id,
				tipo: facturas.tipo,
				punto_venta: facturas.punto_venta,
				numero: facturas.numero,
				importe: recibo_imputaciones.importe,
				credito: esCreditoVenta
			})
			.from(recibo_imputaciones)
			.innerJoin(facturas, eq(facturas.id, recibo_imputaciones.factura_id))
			.where(eq(recibo_imputaciones.recibo_id, id))
			.orderBy(recibo_imputaciones.id)
	]);
	const facturasImputadas = imputacionesFacturas.map((f) => ({
		...f,
		codigo: formatearFactura(f.tipo as TipoFactura, f.punto_venta, f.numero)
	}));
	const imputado = redondearPrecio(
		imputaciones.reduce((s, i) => s + i.monto, 0) +
			facturasImputadas.reduce((s, f) => s + (f.credito ? -f.importe : f.importe), 0)
	);
	return {
		...recibo,
		codigo: formatearRecibo(recibo.numero),
		medios,
		imputaciones,
		facturas: facturasImputadas,
		imputado,
		disponible: recibo.anulado ? 0 : redondearPrecio(recibo.total - imputado)
	};
});

const CuentasCorrientesSchema = v.object({
	busqueda: texto(80),
	entrega: v.optional(v.picklist(ENTREGAS)),
	antiguedad: v.optional(v.picklist(ANTIGUEDADES))
});

export const getPendientesClientes = query(CuentasCorrientesSchema, async (filtros) => {
	await requirePermission('finanzas', 'view');
	return pendientesPorCliente(filtros);
});

export const getCuentasCorrientes = query(CuentasCorrientesSchema, async (filtros) => {
	await requirePermission('finanzas', 'view');
	return cuentasDeClientes(filtros);
});

export const getCuentaCorriente = query(v.number(), async (contactoId) => {
	await requirePermission('finanzas', 'view');
	const [cliente] = await db
		.select({
			id: contactos.id,
			razon_social: contactos.razon_social,
			cuit: contactos.cuit,
			email: contactos.email,
			telefono: contactos.telefono
		})
		.from(contactos)
		.where(eq(contactos.id, contactoId));
	if (!cliente) error(404, 'Cliente no encontrado');
	const [pendientes, recibosCliente, chequesCliente, historial, facturasCliente] =
		await Promise.all([
			pedidosConSaldo(contactoId),
			db
				.select({
					id: recibos.id,
					numero: recibos.numero,
					fecha: recibos.fecha,
					moneda: recibos.moneda,
					total: recibos.total,
					imputado: imputadoRecibo,
					anulado: recibos.anulado,
					ajuste: recibos.ajuste,
					comprobante_externo: recibos.comprobante_externo
				})
				.from(recibos)
				.where(eq(recibos.contacto_id, contactoId))
				.orderBy(desc(recibos.fecha), desc(recibos.numero))
				.limit(100),
			db
				.select({
					id: cheques.id,
					banco: cheques.banco,
					numero: cheques.numero,
					electronico: cheques.electronico,
					fecha_pago: cheques.fecha_pago,
					importe: cheques.importe,
					moneda: cheques.moneda,
					estado: cheques.estado,
					observaciones: cheques.observaciones
				})
				.from(cheques)
				.where(
					and(
						eq(cheques.contacto_id, contactoId),
						inArray(cheques.estado, ['en_cartera', 'depositado', 'rechazado'])
					)
				)
				.orderBy(cheques.fecha_pago),
			db
				.select({
					id: pedidos.id,
					numero: pedidos.numero_pedido,
					fecha: pedidos.fecha_pedido,
					moneda: pedidos.moneda,
					total: pedidos.precio_total,
					pagado: pagadoDelPedido
				})
				.from(pedidos)
				.innerJoin(estados, eq(estados.id, pedidos.estado_id))
				.where(and(eq(pedidos.contacto_id, contactoId), pedidoCobrable))
				.orderBy(desc(pedidos.fecha_pedido))
				.limit(30),
			facturasConSaldo(contactoId)
		]);
	const comprobantes = facturasCliente.map((f) => ({
		...f,
		codigo: formatearFactura(f.tipo as TipoFactura, f.punto_venta, f.numero)
	}));
	return {
		cliente,
		pendientes,
		recibos: recibosCliente.map((r) => ({
			...r,
			codigo: formatearRecibo(r.numero),
			disponible: r.anulado ? 0 : redondearPrecio(r.total - r.imputado)
		})),
		cheques: chequesCliente,
		historial,
		facturas: comprobantes.filter((f) => !f.credito),
		creditos: comprobantes.filter((f) => f.credito)
	};
});

async function refrescarTesoreria(...cuentaIds: number[]) {
	await Promise.all([
		getCuentas().refresh(),
		getUltimosMovimientos().refresh(),
		...[...new Set(cuentaIds)].map((cuenta_id) => getMovimientos({ cuenta_id }).refresh())
	]);
}

const refrescarCheques = () => getResumenCheques().refresh();

async function refrescarCobranza(
	contactoId: number,
	cuentas: number[],
	pedidosAfectados: { id: number }[]
) {
	await Promise.all([
		refrescarTesoreria(...cuentas),
		refrescarCheques(),
		getPedidosConSaldo(contactoId).refresh(),
		getFacturasConSaldo(contactoId).refresh(),
		getCuentaCorriente(contactoId).refresh(),
		...pedidosAfectados.flatMap((pedido) => [
			getPedidoById(pedido.id).refresh(),
			getPagosByPedido(pedido.id).refresh(),
			getHistorialPedido(pedido.id).refresh()
		])
	]);
}
