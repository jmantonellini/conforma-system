import { error } from '@sveltejs/kit';
import {
	and,
	asc,
	desc,
	eq,
	ilike,
	inArray,
	isNull,
	or,
	sql,
	type AnyColumn,
	type SQL
} from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	comprobantes_compra,
	contactos,
	empleados,
	insumos,
	orden_compra_lineas,
	ordenes_compra,
	pedidos,
	proveedores,
	recepcion_compra_lineas,
	recepciones_compra,
	unidadInsumo,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { condicionPeriodo, ordenSegun } from '#lib/server/listados.ts';
import { formatearComprobante } from '#lib/modulos/finanzas/tipos.ts';
import type { FiltrosCompras } from './filtros';
import {
	ESTADOS_ABIERTOS,
	estadoSegunRecepcion,
	formatearOrdenCompra,
	type EntregaCompra,
	type EstadoOrdenCompra,
	type OrdenOrdenesCompra
} from './tipos';

const abierta = inArray(ordenes_compra.estado, [...ESTADOS_ABIERTOS]);

const CONDICION_ENTREGA: Record<EntregaCompra, SQL> = {
	atrasadas: sql`${abierta} and ${ordenes_compra.fecha_entrega} < now()`,
	proximas: sql`${abierta} and ${ordenes_compra.fecha_entrega} between now() and now() + interval '7 days'`,
	sin_fecha: sql`${abierta} and ${ordenes_compra.fecha_entrega} is null`
};

const COLUMNAS_ORDEN: Record<OrdenOrdenesCompra, (AnyColumn | SQL)[]> = {
	numero: [ordenes_compra.numero],
	fecha: [ordenes_compra.fecha],
	proveedor: [sql`lower(${contactos.razon_social})`],
	entrega: [ordenes_compra.fecha_entrega],
	estado: [
		sql`array_position(array['borrador','enviada','parcial','recibida','cancelada'], ${ordenes_compra.estado})`
	],
	total: [ordenes_compra.total]
};

const recibidoOrden = sql<number>`coalesce((select sum(l.cantidad_recibida * l.precio_unitario) from ${orden_compra_lineas} l where l.orden_compra_id = ${ordenes_compra.id}), 0)`;

function condiciones(filtros: Partial<FiltrosCompras>) {
	const search = filtros.search?.trim();
	const termino = search ? `%${search}%` : undefined;
	const numero = Number(search?.replace(/\D/g, ''));
	const responsables = filtros.responsables ?? [];
	return and(
		termino
			? or(
					ilike(contactos.razon_social, termino),
					ilike(contactos.cuit, termino),
					ilike(ordenes_compra.observaciones, termino),
					sql`exists (select 1 from ${orden_compra_lineas} l where l.orden_compra_id = ${ordenes_compra.id} and l.descripcion ilike ${termino})`,
					numero ? eq(ordenes_compra.numero, numero) : undefined
				)
			: undefined,
		filtros.estados?.length ? inArray(ordenes_compra.estado, filtros.estados) : undefined,
		responsables.length || filtros.sinResponsable
			? or(
					responsables.length ? inArray(ordenes_compra.responsable_id, responsables) : undefined,
					filtros.sinResponsable ? isNull(ordenes_compra.responsable_id) : undefined
				)
			: undefined,
		filtros.entrega ? CONDICION_ENTREGA[filtros.entrega] : undefined,
		filtros.monedas?.length ? inArray(ordenes_compra.moneda, filtros.monedas) : undefined,
		condicionPeriodo(ordenes_compra.fecha, filtros.fecha)
	);
}

export async function listarOrdenesCompra(filtros: Partial<FiltrosCompras> & { limit?: number }) {
	const page = filtros.page ?? 1;
	const limit = filtros.limit ?? 50;
	const where = condiciones(filtros);
	const desde = () =>
		db
			.select({
				id: ordenes_compra.id,
				numero: ordenes_compra.numero,
				fecha: ordenes_compra.fecha,
				fecha_entrega: ordenes_compra.fecha_entrega,
				moneda: ordenes_compra.moneda,
				estado: ordenes_compra.estado,
				total: ordenes_compra.total,
				recibido: recibidoOrden.mapWith(Number),
				observaciones: ordenes_compra.observaciones,
				proveedor_id: ordenes_compra.proveedor_id,
				proveedor: contactos.razon_social,
				responsable_nombre: empleados.nombre,
				responsable_apellido: empleados.apellido,
				creada_por: usuarios.username,
				lineas:
					sql<number>`(select count(*) from ${orden_compra_lineas} l where l.orden_compra_id = ${ordenes_compra.id})`.mapWith(
						Number
					)
			})
			.from(ordenes_compra)
			.innerJoin(proveedores, eq(proveedores.id, ordenes_compra.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.leftJoin(empleados, eq(empleados.id, ordenes_compra.responsable_id))
			.leftJoin(usuarios, eq(usuarios.id, ordenes_compra.creada_por));

	const [filas, totales] = await Promise.all([
		desde()
			.where(where)
			.orderBy(
				...(ordenSegun(COLUMNAS_ORDEN, filtros.sort, filtros.direction ?? 'asc') ?? [
					sql`${abierta} desc`
				]),
				desc(ordenes_compra.numero)
			)
			.limit(limit)
			.offset((page - 1) * limit),
		db
			.select({
				moneda: ordenes_compra.moneda,
				cantidad: sql<number>`count(*)::int`,
				importe:
					sql<number>`coalesce(sum(${ordenes_compra.total}) filter (where ${ordenes_compra.estado} <> 'cancelada'), 0)`.mapWith(
						Number
					)
			})
			.from(ordenes_compra)
			.innerJoin(proveedores, eq(proveedores.id, ordenes_compra.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(where)
			.groupBy(ordenes_compra.moneda)
			.orderBy(ordenes_compra.moneda)
	]);
	const total = totales.reduce((suma, fila) => suma + fila.cantidad, 0);
	return {
		data: filas.map((fila) => ({ ...fila, codigo: formatearOrdenCompra(fila.numero) })),
		total,
		totales,
		totalPages: Math.ceil(total / limit),
		currentPage: page
	};
}

export async function obtenerOrdenCompra(id: number) {
	const [orden] = await db
		.select({
			orden: ordenes_compra,
			proveedor: {
				id: contactos.id,
				razon_social: contactos.razon_social,
				cuit: contactos.cuit,
				telefono: contactos.telefono,
				email: contactos.email,
				calle: contactos.calle,
				numero: contactos.numero,
				ciudad: contactos.ciudad,
				provincia: contactos.provincia,
				contacto_nombre: proveedores.contacto_nombre,
				contacto_email: proveedores.contacto_email,
				contacto_telefono: proveedores.contacto_telefono,
				condiciones_pago: proveedores.condiciones_pago
			},
			responsable: { nombre: empleados.nombre, apellido: empleados.apellido },
			creador: usuarios.username,
			pedido: pedidos.numero_pedido
		})
		.from(ordenes_compra)
		.innerJoin(proveedores, eq(proveedores.id, ordenes_compra.proveedor_id))
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.leftJoin(empleados, eq(empleados.id, ordenes_compra.responsable_id))
		.leftJoin(usuarios, eq(usuarios.id, ordenes_compra.creada_por))
		.leftJoin(pedidos, eq(pedidos.id, ordenes_compra.pedido_id))
		.where(eq(ordenes_compra.id, id));
	if (!orden) error(404, 'Orden de compra no encontrada');

	const recibio = empleados;
	const [lineas, recepciones, comprobantes] = await Promise.all([
		db
			.select({
				id: orden_compra_lineas.id,
				insumo_id: orden_compra_lineas.insumo_id,
				insumo_codigo: insumos.codigo,
				descripcion: orden_compra_lineas.descripcion,
				codigo_proveedor: orden_compra_lineas.codigo_proveedor,
				unidad: orden_compra_lineas.unidad,
				unidad_base: unidadInsumo,
				presentacion_id: orden_compra_lineas.presentacion_id,
				factor: orden_compra_lineas.factor,
				cantidad: orden_compra_lineas.cantidad,
				precio_unitario: orden_compra_lineas.precio_unitario,
				cantidad_recibida: orden_compra_lineas.cantidad_recibida
			})
			.from(orden_compra_lineas)
			.leftJoin(insumos, eq(insumos.id, orden_compra_lineas.insumo_id))
			.where(eq(orden_compra_lineas.orden_compra_id, id))
			.orderBy(asc(orden_compra_lineas.posicion)),
		db
			.select({
				id: recepciones_compra.id,
				fecha: recepciones_compra.fecha,
				remito: recepciones_compra.remito,
				observaciones: recepciones_compra.observaciones,
				recibio_nombre: recibio.nombre,
				recibio_apellido: recibio.apellido,
				lineas: sql<
					{ descripcion: string; cantidad: number; unidad: string | null }[]
				>`coalesce((select json_agg(json_build_object('descripcion', l.descripcion, 'cantidad', r.cantidad::float, 'unidad', l.unidad) order by l.posicion) from ${recepcion_compra_lineas} r join ${orden_compra_lineas} l on l.id = r.linea_id where r.recepcion_id = ${recepciones_compra.id}), '[]')`
			})
			.from(recepciones_compra)
			.leftJoin(recibio, eq(recibio.id, recepciones_compra.recibio_id))
			.where(eq(recepciones_compra.orden_compra_id, id))
			.orderBy(desc(recepciones_compra.fecha), desc(recepciones_compra.id)),
		db
			.select({
				id: comprobantes_compra.id,
				tipo: comprobantes_compra.tipo,
				punto_venta: comprobantes_compra.punto_venta,
				numero: comprobantes_compra.numero,
				fecha: comprobantes_compra.fecha,
				moneda: comprobantes_compra.moneda,
				total: comprobantes_compra.total,
				neto: sql<number>`${comprobantes_compra.neto_gravado} + ${comprobantes_compra.no_gravado} + ${comprobantes_compra.exento}`.mapWith(
					Number
				),
				anulado: comprobantes_compra.anulado
			})
			.from(comprobantes_compra)
			.where(eq(comprobantes_compra.orden_compra_id, id))
			.orderBy(asc(comprobantes_compra.fecha))
	]);

	return {
		...orden.orden,
		codigo: formatearOrdenCompra(orden.orden.numero),
		proveedor: orden.proveedor,
		responsable: orden.responsable?.nombre ? orden.responsable : null,
		creador: orden.creador,
		pedido: orden.pedido,
		lineas,
		recepciones,
		comprobantes: comprobantes.map((c) => ({
			...c,
			codigo: formatearComprobante(c.tipo, c.punto_venta, c.numero)
		}))
	};
}

export async function siguienteNumeroTx(tx: Tx) {
	await tx.execute(sql`lock table ${ordenes_compra} in share row exclusive mode`);
	const [{ siguiente }] = await tx
		.select({
			siguiente: sql<number>`coalesce(max(${ordenes_compra.numero}), 0) + 1`.mapWith(Number)
		})
		.from(ordenes_compra);
	return siguiente;
}

export async function actualizarEstadoPorRecepcionTx(tx: Tx, ordenId: number) {
	const lineas = await tx
		.select({
			cantidad: orden_compra_lineas.cantidad,
			cantidad_recibida: orden_compra_lineas.cantidad_recibida
		})
		.from(orden_compra_lineas)
		.where(eq(orden_compra_lineas.orden_compra_id, ordenId));
	const estado: EstadoOrdenCompra | null = estadoSegunRecepcion(lineas);
	if (estado) {
		await tx.update(ordenes_compra).set({ estado }).where(eq(ordenes_compra.id, ordenId));
	}
	return estado;
}
