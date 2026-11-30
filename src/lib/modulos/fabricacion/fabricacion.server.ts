import { aliasedTable, and, desc, eq, sql } from 'drizzle-orm';
import { db, type Tx } from '$lib/server/db';
import { estados, ordenes_fabricacion, unidades_fabricacion } from '$lib/server/db/schema';
import { prioridadPorEstado } from '$lib/server/estados';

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
		sql`case when ${activa} then ${ordenes_fabricacion.prioridad} end desc nulls last`,
		sql`case when ${activa} then ${ordenes_fabricacion.posicion} end asc nulls last`,
		sql`case when ${activa} then ${prioridadPorEstado(estadoOrden.slug, ['en_produccion', 'preparando_material'])} end`,
		sql`case when ${activa} then ${ordenes_fabricacion.fecha_fin_estimada} end asc nulls last`,
		desc(ordenes_fabricacion.id)
	];
}
