import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	contactos,
	insumos,
	lugares,
	nombreInsumo,
	orden_entrega_lineas,
	ordenes_entrega
} from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { lugarAccesible, type AccesoEntregas } from './acceso.server';
import type { OrdenReparto } from './reparto/tipos';
import { formatearOrdenEntrega } from './tipos';
import { enlaceMapa } from './ubicacion';

const MAXIMO = 200;

export async function ordenesEnReparto(
	acceso: AccesoEntregas,
	ejecutor: Ejecutor = db
): Promise<OrdenReparto[]> {
	const ordenes = await ejecutor
		.select({
			id: ordenes_entrega.id,
			numero: ordenes_entrega.numero,
			estado: sql<'preparada' | 'en_vehiculo'>`${ordenes_entrega.estado}`,
			fecha_entrega: ordenes_entrega.fecha_entrega,
			notas: ordenes_entrega.notas,
			lugar: lugares.nombre,
			direccion: lugares.direccion,
			localidad: lugares.localidad,
			provincia: lugares.provincia,
			latitud: lugares.latitud,
			longitud: lugares.longitud,
			observaciones: lugares.observaciones,
			cliente: contactos.razon_social
		})
		.from(ordenes_entrega)
		.innerJoin(lugares, eq(lugares.id, ordenes_entrega.lugar_id))
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.where(
			and(
				inArray(ordenes_entrega.estado, ['preparada', 'en_vehiculo']),
				lugarAccesible(ordenes_entrega.lugar_id, acceso)
			)
		)
		.orderBy(
			sql`${ordenes_entrega.estado} = 'en_vehiculo' desc`,
			sql`${ordenes_entrega.fecha_entrega} asc nulls last`,
			asc(ordenes_entrega.numero)
		)
		.limit(MAXIMO);
	if (!ordenes.length) return [];
	const lineas = await ejecutor
		.select({
			orden_id: orden_entrega_lineas.orden_entrega_id,
			id: orden_entrega_lineas.id,
			nombre: nombreInsumo,
			unidad: orden_entrega_lineas.unidad,
			preparada: sql<number>`coalesce(${orden_entrega_lineas.cantidad_preparada}, 0)`.mapWith(
				Number
			)
		})
		.from(orden_entrega_lineas)
		.innerJoin(insumos, eq(insumos.id, orden_entrega_lineas.insumo_id))
		.where(
			inArray(
				orden_entrega_lineas.orden_entrega_id,
				ordenes.map((orden) => orden.id)
			)
		)
		.orderBy(asc(orden_entrega_lineas.posicion));
	return ordenes.map(
		({ numero, direccion, localidad, provincia, latitud, longitud, ...orden }) => ({
			...orden,
			direccion: [direccion, localidad, provincia].filter(Boolean).join(', '),
			mapa: enlaceMapa({ direccion, localidad, provincia, latitud, longitud }),
			codigo: formatearOrdenEntrega(numero),
			fecha_entrega: orden.fecha_entrega?.toISOString() ?? null,
			lineas: lineas
				.filter((linea) => linea.orden_id === orden.id)
				.map(({ orden_id: _, ...linea }) => linea)
		})
	);
}
