import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { direction } from '#lib/server/listados.ts';
import { asc, desc, eq } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import {
	comprobante_compra_cuentas,
	comprobantes_compra,
	contactos,
	cuentas_contables,
	orden_pago_imputaciones,
	ordenes_pago,
	proveedores,
	regimenes_retencion
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { historialAuditoria } from '#lib/server/auditoria.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
import {
	anularComprobanteTx,
	anticiposPorProveedor,
	condicionesDeProveedor,
	crearComprobanteTx,
	crearProveedorRapidoTx,
	editarComprobanteTx,
	guardarDatosFiscalesTx,
	pendienteDeProveedor
} from './compras.server';
import {
	columnasComprobante,
	conCodigo,
	cuentasDeProveedores,
	datosProveedor,
	listarComprobantes,
	proveedoresConSaldo
} from './compras-listado.server';
import {
	ComprobanteSchema,
	EdicionSchema,
	FiscalSchema,
	ProveedorRapidoSchema
} from './compras.schema';
import { CATEGORIAS_COMPRA, ORDEN_COMPRAS, formatearOrdenPago } from './tipos';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');

export const getProveedoresFinanzas = query(
	v.object({ busqueda: v.optional(v.string(), ''), incluir: v.optional(v.number()) }),
	async ({ busqueda, incluir }) => {
		await requirePermission('finanzas', 'view');
		return proveedoresConSaldo(busqueda, incluir);
	}
);

export const getCondicionesProveedor = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	return condicionesDeProveedor(db, id);
});

export const getRegimenes = query(async () => {
	await requirePermission('finanzas', 'view');
	return db
		.select()
		.from(regimenes_retencion)
		.orderBy(desc(regimenes_retencion.activo), asc(regimenes_retencion.codigo));
});

const RegimenSchema = v.object({
	id: v.number(),
	descripcion: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(120)),
	minimo_no_sujeto: v.pipe(v.number(), v.minValue(0)),
	alicuota_inscripto: v.pipe(v.number(), v.minValue(0), v.maxValue(100)),
	alicuota_no_inscripto: v.pipe(v.number(), v.minValue(0), v.maxValue(100)),
	minimo_retencion: v.pipe(v.number(), v.minValue(0)),
	activo: v.boolean()
});

export const guardarRegimen = command(RegimenSchema, async ({ id, ...datos }) => {
	await requirePermission('finanzas', 'edit');
	await db.update(regimenes_retencion).set(datos).where(eq(regimenes_retencion.id, id));
	await getRegimenes().refresh();
});

export const crearProveedorRapido = command(ProveedorRapidoSchema, async (data) => {
	await requirePermission('finanzas', 'create');
	const id = await db.transaction((tx) => crearProveedorRapidoTx(tx, data));
	return { id };
});

export const guardarDatosFiscales = command(FiscalSchema, async (data) => {
	await requirePermission('finanzas', 'edit');
	await db.transaction((tx) => guardarDatosFiscalesTx(tx, data));
	await getCondicionesProveedor(data.id).refresh();
	await getCuentaProveedor(data.id).refresh();
});

export const crearComprobante = command(ComprobanteSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	const comprobante = await db.transaction((tx) => crearComprobanteTx(tx, data, user.id));
	await Promise.all([
		getCondicionesProveedor(data.proveedor_id).refresh(),
		getComprobantesPendientes(data.proveedor_id).refresh(),
		getCuentaProveedor(data.proveedor_id).refresh()
	]);
	return { id: comprobante.id };
});

export const editarComprobante = command(EdicionSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const proveedorId = await db.transaction((tx) => editarComprobanteTx(tx, data, user.id));
	await Promise.all([
		getComprobante(data.id).refresh(),
		getCondicionesProveedor(proveedorId).refresh(),
		getComprobantesPendientes(proveedorId).refresh(),
		getCuentaProveedor(proveedorId).refresh()
	]);
});

export const anularComprobante = command(v.number(), async (id) => {
	await requirePermission('finanzas', 'delete');
	const proveedorId = await db.transaction((tx) => anularComprobanteTx(tx, id));
	await Promise.all([getComprobante(id).refresh(), getCuentaProveedor(proveedorId).refresh()]);
});

export const getComprobantesPendientes = query(v.number(), async (proveedorId) => {
	await requirePermission('finanzas', 'view');
	const filas = await db
		.select(columnasComprobante)
		.from(comprobantes_compra)
		.where(pendienteDeProveedor(proveedorId))
		.orderBy(asc(comprobantes_compra.fecha), asc(comprobantes_compra.id));
	return filas.map(conCodigo);
});

const ComprobantesSchema = v.object({
	busqueda: texto(80),
	estado: v.optional(v.picklist(['todos', 'pendientes', 'vencidos']), 'todos'),
	categorias: v.optional(v.array(v.picklist(CATEGORIAS_COMPRA))),
	sort: v.optional(v.picklist(ORDEN_COMPRAS)),
	monedas: v.optional(v.array(v.picklist(MONEDAS))),
	fecha: v.optional(v.string()),
	direction,
	exportar: v.optional(v.boolean()),
	pagina: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
});

export const getComprobantes = query(ComprobantesSchema, async (filtros) => {
	await requirePermission('finanzas', 'view');
	return listarComprobantes(filtros);
});

export const getComprobante = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [comprobante] = await db
		.select({
			...columnasComprobante,
			tipo_cambio: comprobantes_compra.tipo_cambio,
			iva_21: comprobantes_compra.iva_21,
			iva_105: comprobantes_compra.iva_105,
			iva_27: comprobantes_compra.iva_27,
			percepcion_iva: comprobantes_compra.percepcion_iva,
			percepcion_iibb: comprobantes_compra.percepcion_iibb,
			otros_impuestos: comprobantes_compra.otros_impuestos,
			regimen_ganancias: comprobantes_compra.regimen_ganancias,
			saldo_inicial: comprobantes_compra.saldo_inicial,
			pagado_previo: comprobantes_compra.pagado_previo,
			created_at: comprobantes_compra.created_at,
			proveedor_id: comprobantes_compra.proveedor_id,
			orden_compra_id: comprobantes_compra.orden_compra_id,
			proveedor: contactos.razon_social,
			cuit: contactos.cuit
		})
		.from(comprobantes_compra)
		.innerJoin(proveedores, eq(proveedores.id, comprobantes_compra.proveedor_id))
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(eq(comprobantes_compra.id, id));
	if (!comprobante) error(404, 'Comprobante no encontrado');
	const pagosComprobante = await db
		.select({
			id: ordenes_pago.id,
			numero: ordenes_pago.numero,
			fecha: ordenes_pago.fecha,
			anulado: ordenes_pago.anulado,
			importe: orden_pago_imputaciones.importe
		})
		.from(orden_pago_imputaciones)
		.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_imputaciones.orden_pago_id))
		.where(eq(orden_pago_imputaciones.comprobante_id, id))
		.orderBy(ordenes_pago.fecha);
	const imputaciones = await db
		.select({
			cuenta_id: comprobante_compra_cuentas.cuenta_contable_id,
			codigo: cuentas_contables.codigo,
			nombre: cuentas_contables.nombre,
			importe: comprobante_compra_cuentas.importe
		})
		.from(comprobante_compra_cuentas)
		.innerJoin(
			cuentas_contables,
			eq(cuentas_contables.id, comprobante_compra_cuentas.cuenta_contable_id)
		)
		.where(eq(comprobante_compra_cuentas.comprobante_id, id))
		.orderBy(asc(comprobante_compra_cuentas.id));
	return {
		imputaciones,
		...conCodigo(comprobante),
		historial: await historialAuditoria('comprobante_compra', [id]),
		pagos: pagosComprobante.map((p) => ({ ...p, codigo: formatearOrdenPago(p.numero) }))
	};
});

export const getCuentasProveedores = query(v.optional(v.string(), ''), async (busqueda) => {
	await requirePermission('finanzas', 'view');
	return cuentasDeProveedores(busqueda);
});

export const getCuentaProveedor = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [proveedor] = await db
		.select(datosProveedor)
		.from(proveedores)
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(eq(proveedores.id, id));
	if (!proveedor) error(404, 'Proveedor no encontrado');
	const [pendientes, ultimos, pagos, anticipos] = await Promise.all([
		db
			.select(columnasComprobante)
			.from(comprobantes_compra)
			.where(pendienteDeProveedor(id))
			.orderBy(asc(comprobantes_compra.fecha)),
		db
			.select(columnasComprobante)
			.from(comprobantes_compra)
			.where(eq(comprobantes_compra.proveedor_id, id))
			.orderBy(desc(comprobantes_compra.fecha))
			.limit(30),
		db
			.select({
				id: ordenes_pago.id,
				numero: ordenes_pago.numero,
				fecha: ordenes_pago.fecha,
				moneda: ordenes_pago.moneda,
				total: ordenes_pago.total,
				anulado: ordenes_pago.anulado
			})
			.from(ordenes_pago)
			.where(eq(ordenes_pago.proveedor_id, id))
			.orderBy(desc(ordenes_pago.fecha), desc(ordenes_pago.numero))
			.limit(30),
		anticiposPorProveedor(db, id)
	]);
	return {
		proveedor,
		pendientes: pendientes.map(conCodigo),
		comprobantes: ultimos.map(conCodigo),
		pagos: pagos.map((p) => ({ ...p, codigo: formatearOrdenPago(p.numero) })),
		anticipos
	};
});
