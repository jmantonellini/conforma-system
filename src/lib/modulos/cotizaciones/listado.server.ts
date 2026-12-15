import {
	and,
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
import { db } from '#lib/server/db/index.ts';
import { contactos, cotizaciones, empleados, estados } from '#lib/server/db/schema/index.ts';
import { prioridadPorEstado } from '#lib/server/estados.ts';
import { condicionPeriodo, ordenSegun } from '#lib/server/listados.ts';
import type { FiltrosCotizaciones } from './filtros';
import type { OrdenCotizaciones } from './tipos';

const COLUMNAS_ORDEN: Record<OrdenCotizaciones, (AnyColumn | SQL)[]> = {
	numero: [cotizaciones.id],
	cliente: [sql`lower(${contactos.razon_social})`],
	fecha: [cotizaciones.created_at],
	total: [cotizaciones.precio_total],
	estado: [estados.orden]
};

function condiciones(filtros: Partial<FiltrosCotizaciones>) {
	const termino = filtros.search ? `%${filtros.search}%` : null;
	const asignadas = filtros.asignadas ?? [];
	return and(
		termino
			? or(
					ilike(cotizaciones.numero_cotizacion, termino),
					ilike(contactos.razon_social, termino),
					ilike(contactos.nombre, termino),
					ilike(contactos.apellido, termino),
					ilike(contactos.telefono, termino),
					ilike(contactos.email, termino),
					ilike(contactos.cuit, termino)
				)
			: undefined,
		filtros.estados?.length ? inArray(cotizaciones.estado_id, filtros.estados) : undefined,
		asignadas.length || filtros.sinAsignar
			? or(
					asignadas.length ? inArray(cotizaciones.asignada_a, asignadas) : undefined,
					filtros.sinAsignar ? isNull(cotizaciones.asignada_a) : undefined
				)
			: undefined,
		filtros.canales?.length ? inArray(cotizaciones.canal, filtros.canales) : undefined,
		filtros.tipos?.length ? inArray(cotizaciones.tipo_trabajo, filtros.tipos) : undefined,
		filtros.monedas?.length ? inArray(cotizaciones.moneda, filtros.monedas) : undefined,
		condicionPeriodo(cotizaciones.created_at, filtros.fecha)
	);
}

export async function listarCotizaciones(filtros: Partial<FiltrosCotizaciones>) {
	const page = filtros.page ?? 1;
	const limit = filtros.limit ?? 50;
	const where = condiciones(filtros);

	const [data, totales] = await Promise.all([
		db
			.select({
				id: cotizaciones.id,
				numero_cotizacion: cotizaciones.numero_cotizacion,
				cliente_nombre: contactos.razon_social,
				canal: cotizaciones.canal,
				tipo_trabajo: cotizaciones.tipo_trabajo,
				created_at: cotizaciones.created_at,
				precio_total: cotizaciones.precio_total,
				moneda: cotizaciones.moneda,
				estado_id: cotizaciones.estado_id,
				estado_nombre: estados.nombre,
				estado_color: estados.color,
				estado_slug: estados.slug,
				asignado_nombre: empleados.nombre,
				asignado_apellido: empleados.apellido
			})
			.from(cotizaciones)
			.leftJoin(contactos, eq(cotizaciones.contacto_id, contactos.id))
			.leftJoin(estados, eq(cotizaciones.estado_id, estados.id))
			.leftJoin(empleados, eq(cotizaciones.asignada_a, empleados.id))
			.where(where)
			.orderBy(
				...(ordenSegun(COLUMNAS_ORDEN, filtros.sort, filtros.direction ?? 'asc') ?? [
					prioridadPorEstado(estados.slug, [
						'ingresada',
						'asignada',
						'en_cotizacion',
						'lista_para_enviar',
						'enviada'
					])
				]),
				desc(cotizaciones.id)
			)
			.limit(limit)
			.offset((page - 1) * limit),
		db
			.select({
				moneda: cotizaciones.moneda,
				cantidad: sql<number>`count(*)::int`,
				importe: sql<number>`coalesce(sum(${cotizaciones.precio_total}), 0)`.mapWith(Number)
			})
			.from(cotizaciones)
			.leftJoin(contactos, eq(cotizaciones.contacto_id, contactos.id))
			.leftJoin(estados, eq(cotizaciones.estado_id, estados.id))
			.where(where)
			.groupBy(cotizaciones.moneda)
			.orderBy(cotizaciones.moneda)
	]);

	const total = totales.reduce((suma, fila) => suma + fila.cantidad, 0);
	return { data, total, totales, totalPages: Math.ceil(total / limit), currentPage: page };
}
