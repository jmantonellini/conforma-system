import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { condicionPeriodo, direction, ordenSegun } from '#lib/server/listados.ts';
import { ORDEN_ORDENES_PAGO, TIPOS_MEDIO_PAGO } from './tipos';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	cheques,
	comprobantes_compra,
	contactos,
	cuentas_fondos,
	orden_pago_imputaciones,
	orden_pago_medios,
	ordenes_pago,
	proveedores,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { historialAuditoria } from '#lib/server/auditoria.ts';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { MONEDAS, type Moneda } from '#lib/utils/moneda.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { getComprobantesPendientes, getCuentaProveedor } from './compras.remote';
import {
	getCuentas,
	getMovimientos,
	getResumenCheques,
	getUltimosMovimientos
} from './tesoreria.remote';
import {
	esNotaCredito,
	formatearCertificado,
	formatearComprobante,
	formatearOrdenPago
} from './tipos';
import { ref } from './sql.server';
import {
	crearOrdenPagoTx,
	anularOrdenPagoTx,
	corregirChequePropioTx,
	reponerChequeTx,
	datosRetencion
} from './pagos.server';
import { AnularSchema, DatosChequeSchema, OrdenSchema, PreviewSchema } from './pagos.schema';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');

export const calcularRetencion = query(PreviewSchema, async (data) => {
	await requirePermission('finanzas', 'view');
	const { comprobantes: _, ...resultado } = await datosRetencion(
		db,
		data.proveedor_id,
		fechaDesdeInput(data.fecha),
		data.imputaciones
	);
	return resultado;
});

export const crearOrdenPago = command(OrdenSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	const resultado = await db.transaction((tx) => crearOrdenPagoTx(tx, data, user));
	await refrescarPagos(data.proveedor_id, resultado.cuentas);
	return { id: resultado.id };
});

export const anularOrdenPago = command(AnularSchema, async (data) => {
	await requirePermission('finanzas', 'delete');
	const resultado = await db.transaction((tx) => anularOrdenPagoTx(tx, data));
	await refrescarPagos(resultado.proveedor, resultado.cuentas);
	await getOrdenPago(data.orden_id).refresh();
});

const OrdenesSchema = v.object({
	busqueda: texto(80),
	medios: v.optional(v.array(v.picklist(TIPOS_MEDIO_PAGO))),
	sort: v.optional(v.picklist(ORDEN_ORDENES_PAGO)),
	monedas: v.optional(v.array(v.picklist(MONEDAS))),
	fecha: v.optional(v.string()),
	direction,
	exportar: v.optional(v.boolean()),
	pagina: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
});

async function refrescarCheque(cheque: {
	orden_pago_id: number | null;
	proveedor_id: number | null;
	cuenta_id: number;
}) {
	await Promise.all([
		refrescarPagos(cheque.proveedor_id, [cheque.cuenta_id]),
		getChequesPropios('pendientes').refresh(),
		getChequesPropios('todos').refresh(),
		cheque.orden_pago_id ? getOrdenPago(cheque.orden_pago_id).refresh() : undefined
	]);
}

export const corregirChequePropio = command(DatosChequeSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const cheque = await db.transaction((tx) => corregirChequePropioTx(tx, data, user));
	await refrescarCheque(cheque);
});

export const reponerCheque = command(DatosChequeSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const cheque = await db.transaction((tx) => reponerChequeTx(tx, data, user));
	await refrescarCheque(cheque);
});

export const getOrdenesPago = query(OrdenesSchema, async (filtros) => {
	const { busqueda, pagina } = filtros;
	await requirePermission('finanzas', 'view');
	const limite = filtros.exportar ? 20000 : 50;
	const numero = Number(busqueda.replace(/\D/g, ''));
	const condicion = and(
		busqueda
			? sql`(${contactos.razon_social} ilike ${`%${busqueda}%`}${numero ? sql` or ${ordenes_pago.numero} = ${numero}` : sql``})`
			: undefined,
		filtros.monedas?.length ? inArray(ordenes_pago.moneda, filtros.monedas) : undefined,
		filtros.medios?.length
			? sql`exists (select 1 from ${orden_pago_medios} where ${orden_pago_medios.orden_pago_id} = ${ordenes_pago.id} and ${inArray(orden_pago_medios.tipo, filtros.medios)})`
			: undefined,
		condicionPeriodo(ordenes_pago.fecha, filtros.fecha)
	);
	const columnasOrden = {
		numero: [ordenes_pago.numero],
		fecha: [ordenes_pago.fecha],
		proveedor: [sql`lower(${contactos.razon_social})`],
		total: [ordenes_pago.total]
	};
	const [filas, totales] = await Promise.all([
		db
			.select({
				id: ordenes_pago.id,
				numero: ordenes_pago.numero,
				fecha: ordenes_pago.fecha,
				moneda: ordenes_pago.moneda,
				total: ordenes_pago.total,
				anulado: ordenes_pago.anulado,
				proveedor_id: ordenes_pago.proveedor_id,
				proveedor: contactos.razon_social,
				retenido:
					sql<number>`coalesce((select sum(${ref(orden_pago_medios.importe)}) from ${orden_pago_medios} where ${ref(orden_pago_medios.orden_pago_id)} = ${ref(ordenes_pago.id)} and ${ref(orden_pago_medios.tipo)} = 'retencion'), 0)`.mapWith(
						Number
					),
				medios: sql<
					string[]
				>`coalesce((select array_agg(distinct ${ref(orden_pago_medios.tipo)}) from ${orden_pago_medios} where ${ref(orden_pago_medios.orden_pago_id)} = ${ref(ordenes_pago.id)}), '{}')`
			})
			.from(ordenes_pago)
			.innerJoin(proveedores, eq(proveedores.id, ordenes_pago.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(condicion)
			.orderBy(
				...(ordenSegun(columnasOrden, filtros.sort, filtros.direction) ?? []),
				desc(ordenes_pago.numero)
			)
			.limit(limite)
			.offset((pagina - 1) * limite),
		db
			.select({
				moneda: ordenes_pago.moneda,
				cantidad: sql<number>`count(*)`.mapWith(Number),
				importe:
					sql<number>`coalesce(sum(${ordenes_pago.total}) filter (where not ${ordenes_pago.anulado}), 0)`.mapWith(
						Number
					)
			})
			.from(ordenes_pago)
			.innerJoin(proveedores, eq(proveedores.id, ordenes_pago.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(condicion)
			.groupBy(ordenes_pago.moneda)
			.orderBy(ordenes_pago.moneda)
	]);
	const total = totales.reduce((suma, fila) => suma + fila.cantidad, 0);
	return {
		data: filas.map((f) => ({ ...f, codigo: formatearOrdenPago(f.numero) })),
		total,
		totales,
		paginas: Math.max(1, Math.ceil(total / limite)),
		pagina
	};
});

export const getOrdenPago = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [orden] = await db
		.select({
			id: ordenes_pago.id,
			numero: ordenes_pago.numero,
			fecha: ordenes_pago.fecha,
			moneda: ordenes_pago.moneda,
			total: ordenes_pago.total,
			base_ganancias: ordenes_pago.base_ganancias,
			regimen_ganancias: ordenes_pago.regimen_ganancias,
			observaciones: ordenes_pago.observaciones,
			anulado: ordenes_pago.anulado,
			motivo_anulacion: ordenes_pago.motivo_anulacion,
			proveedor_id: ordenes_pago.proveedor_id,
			proveedor: contactos.razon_social,
			cuit: contactos.cuit,
			calle: contactos.calle,
			numero_calle: contactos.numero,
			ciudad: contactos.ciudad,
			provincia: contactos.provincia,
			condicion_iva: proveedores.condicion_iva,
			usuario: usuarios.username
		})
		.from(ordenes_pago)
		.innerJoin(proveedores, eq(proveedores.id, ordenes_pago.proveedor_id))
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.leftJoin(usuarios, eq(usuarios.id, ordenes_pago.usuario_id))
		.where(eq(ordenes_pago.id, id));
	if (!orden) error(404, 'Orden de pago no encontrada');
	const [medios, imputaciones] = await Promise.all([
		db
			.select({
				id: orden_pago_medios.id,
				tipo: orden_pago_medios.tipo,
				importe: orden_pago_medios.importe,
				detalle: orden_pago_medios.detalle,
				regimen: orden_pago_medios.regimen,
				base_imponible: orden_pago_medios.base_imponible,
				certificado: orden_pago_medios.certificado,
				cuenta: cuentas_fondos.nombre,
				cheque: {
					id: cheques.id,
					numero: cheques.numero,
					banco: cheques.banco,
					fecha_pago: cheques.fecha_pago,
					estado: cheques.estado,
					electronico: cheques.electronico
				}
			})
			.from(orden_pago_medios)
			.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, orden_pago_medios.cuenta_id))
			.leftJoin(cheques, eq(cheques.id, orden_pago_medios.cheque_id))
			.where(eq(orden_pago_medios.orden_pago_id, id))
			.orderBy(orden_pago_medios.id),
		db
			.select({
				id: orden_pago_imputaciones.id,
				importe: orden_pago_imputaciones.importe,
				comprobante_id: comprobantes_compra.id,
				tipo: comprobantes_compra.tipo,
				punto_venta: comprobantes_compra.punto_venta,
				numero: comprobantes_compra.numero,
				fecha: comprobantes_compra.fecha,
				total: comprobantes_compra.total
			})
			.from(orden_pago_imputaciones)
			.innerJoin(
				comprobantes_compra,
				eq(comprobantes_compra.id, orden_pago_imputaciones.comprobante_id)
			)
			.where(eq(orden_pago_imputaciones.orden_pago_id, id))
			.orderBy(asc(comprobantes_compra.fecha))
	]);
	const neto = redondearPrecio(
		imputaciones.reduce((s, i) => s + (esNotaCredito(i.tipo) ? -i.importe : i.importe), 0)
	);
	const empresa = await obtenerEmpresa();
	return {
		...orden,
		historial: await historialAuditoria('orden_pago', [id]),
		empresa: empresa
			? { razon_social: empresa.razon_social, cuit: empresa.cuit, direccion: empresa.direccion }
			: null,
		codigo: formatearOrdenPago(orden.numero),
		medios: medios.map((m) => ({
			...m,
			codigo_certificado: m.certificado ? formatearCertificado(m.certificado) : null
		})),
		imputaciones: imputaciones.map((i) => ({
			...i,
			codigo: formatearComprobante(i.tipo, i.punto_venta, i.numero),
			credito: esNotaCredito(i.tipo)
		})),
		neto,
		a_cuenta: orden.anulado ? 0 : redondearPrecio(orden.total - neto)
	};
});

export const getChequesEnCartera = query(v.picklist(MONEDAS), async (moneda: Moneda) => {
	await requirePermission('finanzas', 'view');
	return db
		.select({
			id: cheques.id,
			banco: cheques.banco,
			numero: cheques.numero,
			electronico: cheques.electronico,
			fecha_pago: cheques.fecha_pago,
			importe: cheques.importe,
			librador: cheques.librador,
			cliente: contactos.razon_social
		})
		.from(cheques)
		.leftJoin(contactos, eq(contactos.id, cheques.contacto_id))
		.where(
			and(eq(cheques.tipo, 'tercero'), eq(cheques.estado, 'en_cartera'), eq(cheques.moneda, moneda))
		)
		.orderBy(asc(cheques.fecha_pago));
});

export const getChequesPropios = query(
	v.optional(v.picklist(['pendientes', 'todos']), 'pendientes'),
	async (vista) => {
		await requirePermission('finanzas', 'view');
		return db
			.select({
				id: cheques.id,
				banco: cheques.banco,
				numero: cheques.numero,
				electronico: cheques.electronico,
				fecha_emision: cheques.fecha_emision,
				fecha_pago: cheques.fecha_pago,
				importe: cheques.importe,
				moneda: cheques.moneda,
				estado: cheques.estado,
				cuenta: cuentas_fondos.nombre,
				cuenta_id: cheques.cuenta_id,
				orden_pago_id: cheques.orden_pago_id,
				orden_numero: ordenes_pago.numero,
				proveedor: contactos.razon_social,
				concepto: cheques.observaciones
			})
			.from(cheques)
			.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, cheques.cuenta_id))
			.leftJoin(ordenes_pago, eq(ordenes_pago.id, cheques.orden_pago_id))
			.leftJoin(proveedores, eq(proveedores.id, cheques.proveedor_id))
			.leftJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(
				and(
					eq(cheques.tipo, 'propio'),
					vista === 'pendientes' ? eq(cheques.estado, 'emitido') : undefined
				)
			)
			.orderBy(asc(cheques.fecha_pago))
			.limit(300);
	}
);

async function refrescarPagos(proveedorId: number | null, cuentaIds: number[]) {
	await Promise.all([
		getCuentas().refresh(),
		getUltimosMovimientos().refresh(),
		getResumenCheques().refresh(),
		getChequesPropios('pendientes').refresh(),
		...(proveedorId
			? [
					getComprobantesPendientes(proveedorId).refresh(),
					getCuentaProveedor(proveedorId).refresh()
				]
			: []),
		...[...new Set(cuentaIds)].map((cuenta_id) => getMovimientos({ cuenta_id }).refresh())
	]);
}
