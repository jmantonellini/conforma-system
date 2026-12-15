import { aliasedTable, and, desc, eq, inArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	estados,
	lineas_pedido,
	ordenes_fabricacion,
	pedidos,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';

export function resumenOrdenes() {
	return db
		.select({
			orden_id: unidades_fabricacion.orden_fabricacion_id,
			total: sql<number>`count(*)::int`.as('total'),
			terminadas: sql<number>`(count(*) filter (where ${estados.es_final}))::int`.as('terminadas'),
			estado_slug: sql<string>`case
				when bool_and(${estados.es_final}) then 'terminado'
				when bool_or(${estados.slug} in ('en_produccion', 'limpieza')) then 'en_produccion'
				when bool_or(${estados.slug} = 'pausado') then 'pausado'
				else (array_agg(${estados.slug} order by ${unidades_fabricacion.id}))[1]
			end`.as('estado_slug')
		})
		.from(unidades_fabricacion)
		.innerJoin(estados, eq(estados.id, unidades_fabricacion.estado_id))
		.groupBy(unidades_fabricacion.orden_fabricacion_id)
		.as('resumen_orden');
}

export function estadoDeOrden(resumen: ReturnType<typeof resumenOrdenes>) {
	const estadoOrden = aliasedTable(estados, 'estado_orden');
	return {
		estadoOrden,
		condicion: and(eq(estadoOrden.flujo, 'fabricacion'), eq(estadoOrden.slug, resumen.estado_slug))
	};
}

export async function siguientesNumeros(tx: Tx, cantidad: number) {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext('numero_unidad'), empresa_actual())`);
	const [{ ultimo }] = await tx
		.select({ ultimo: sql<number>`coalesce(max(${unidades_fabricacion.numero}), 0)::int` })
		.from(unidades_fabricacion);
	return Array.from({ length: cantidad }, (_, indice) => ultimo + indice + 1);
}

export function ordenDeTrabajo(estadoOrden: ReturnType<typeof estadoDeOrden>['estadoOrden']) {
	const activa = sql`coalesce(not ${estadoOrden.es_final}, false)`;
	return [
		sql`${activa} desc`,
		sql`case when ${activa} then ${ordenes_fabricacion.posicion} end asc nulls last`,
		sql`case when ${activa} then ${ordenes_fabricacion.prioridad} end desc nulls last`,
		sql`case when ${activa} then coalesce(${ordenes_fabricacion.fecha_fin_estimada}, ${pedidos.fecha_entrega_prometida}) end asc nulls last`,
		sql`case when ${activa} then ${ordenes_fabricacion.id} end asc`,
		desc(ordenes_fabricacion.id)
	];
}

export function resumenLineas() {
	return db
		.select({
			linea_id: unidades_fabricacion.linea_pedido_id,
			orden_id: sql<number>`min(${unidades_fabricacion.orden_fabricacion_id})`.as('orden_id'),
			total: sql<number>`count(*)::int`.as('total'),
			terminadas: sql<number>`(count(*) filter (where ${estados.es_final}))::int`.as('terminadas')
		})
		.from(unidades_fabricacion)
		.innerJoin(estados, eq(estados.id, unidades_fabricacion.estado_id))
		.where(sql`${unidades_fabricacion.linea_pedido_id} is not null`)
		.groupBy(unidades_fabricacion.linea_pedido_id)
		.as('resumen_linea');
}

export const lineaTieneOrden = (lineaId: SQL | AnyColumn) =>
	sql`(exists (select 1 from ${unidades_fabricacion} where ${unidades_fabricacion.linea_pedido_id} = ${lineaId}) or exists (select 1 from ${ordenes_fabricacion} where ${ordenes_fabricacion.linea_pedido_id} = ${lineaId}))`;

export async function trabajosDeOrden(ordenId: number, ejecutor: Tx | typeof db = db) {
	const [orden] = await ejecutor
		.select({
			linea_pedido_id: ordenes_fabricacion.linea_pedido_id,
			producto_id: ordenes_fabricacion.producto_id,
			cantidad_total: ordenes_fabricacion.cantidad_total
		})
		.from(ordenes_fabricacion)
		.where(eq(ordenes_fabricacion.id, ordenId));
	if (!orden) return [];
	const porLinea = await ejecutor
		.select({
			linea_id: unidades_fabricacion.linea_pedido_id,
			cantidad: sql<number>`count(*)::int`
		})
		.from(unidades_fabricacion)
		.where(
			and(
				eq(unidades_fabricacion.orden_fabricacion_id, ordenId),
				sql`${unidades_fabricacion.linea_pedido_id} is not null`
			)
		)
		.groupBy(unidades_fabricacion.linea_pedido_id);
	const cantidades = new Map(porLinea.map((fila) => [fila.linea_id!, fila.cantidad]));
	if (!cantidades.size && orden.linea_pedido_id) {
		cantidades.set(orden.linea_pedido_id, orden.cantidad_total);
	}
	if (!cantidades.size) {
		return [
			{
				linea_id: null,
				producto_id: orden.producto_id,
				descripcion: null,
				insumos_snapshot: null,
				atributos: null,
				cantidad: orden.cantidad_total
			}
		];
	}
	const lineas = await ejecutor
		.select({
			linea_id: lineas_pedido.id,
			producto_id: lineas_pedido.producto_id,
			descripcion: lineas_pedido.descripcion_personalizada,
			insumos_snapshot: lineas_pedido.insumos_snapshot,
			atributos: lineas_pedido.atributos,
			principal: sql<boolean>`${lineas_pedido.id} = ${orden.linea_pedido_id}`
		})
		.from(lineas_pedido)
		.where(inArray(lineas_pedido.id, [...cantidades.keys()]))
		.orderBy(
			sql`${lineas_pedido.id} = ${orden.linea_pedido_id} desc`,
			lineas_pedido.orden_linea,
			lineas_pedido.id
		);
	return lineas.map(({ principal, ...linea }) => ({
		...linea,
		cantidad: cantidades.get(linea.linea_id) ?? 0
	}));
}
