import { and, asc, countDistinct, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Agrupacion, Rango } from '#lib/modulos/reportes/periodos.ts';
import { enRango, grupoDe } from '#lib/modulos/reportes/rango.server.ts';
import { db } from '#lib/server/db/index.ts';
import {
	contactos,
	insumos,
	lugares,
	nombreInsumo,
	orden_entrega_lineas,
	ordenes_entrega,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';

export type FiltrosConsumo = { clientes?: number[]; lugares?: number[]; insumos?: number[] };

const cantidad = sql`${orden_entrega_lineas.cantidad_entregada} * ${orden_entrega_lineas.factor}`;
const sumaCantidad = sql<number>`coalesce(sum(${cantidad}), 0)`.mapWith(Number);
const sumaCosto =
	sql<number>`coalesce(sum(${cantidad} * coalesce(${orden_entrega_lineas.costo_unitario}, ${insumos.costo_unitario})), 0)`.mapWith(
		Number
	);

const deLugares = ({ clientes, lugares: ids }: FiltrosConsumo) => [
	clientes?.length ? inArray(lugares.contacto_id, clientes) : undefined,
	ids?.length ? inArray(lugares.id, ids) : undefined
];

const entregado = (rango: Rango, filtros: FiltrosConsumo) =>
	and(
		eq(ordenes_entrega.estado, 'entregada'),
		gt(orden_entrega_lineas.cantidad_entregada, 0),
		enRango(ordenes_entrega.entregada_at, rango),
		...deLugares(filtros),
		filtros.insumos?.length ? inArray(orden_entrega_lineas.insumo_id, filtros.insumos) : undefined
	);

export const consumoPorLugar = (rango: Rango, filtros: FiltrosConsumo, ejecutor: Ejecutor = db) =>
	ejecutor
		.select({
			lugar_id: lugares.id,
			lugar: lugares.nombre,
			cliente_id: contactos.id,
			cliente: contactos.razon_social,
			entregas: countDistinct(ordenes_entrega.id),
			costo: sumaCosto
		})
		.from(orden_entrega_lineas)
		.innerJoin(ordenes_entrega, eq(ordenes_entrega.id, orden_entrega_lineas.orden_entrega_id))
		.innerJoin(lugares, eq(lugares.id, ordenes_entrega.lugar_id))
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.innerJoin(insumos, eq(insumos.id, orden_entrega_lineas.insumo_id))
		.where(entregado(rango, filtros))
		.groupBy(lugares.id, contactos.id)
		.orderBy(asc(contactos.razon_social), asc(lugares.nombre));

export const consumoDetallado = (rango: Rango, filtros: FiltrosConsumo, ejecutor: Ejecutor = db) =>
	ejecutor
		.select({
			lugar_id: lugares.id,
			lugar: lugares.nombre,
			cliente: contactos.razon_social,
			insumo_id: insumos.id,
			codigo: insumos.codigo,
			insumo: nombreInsumo,
			unidad: unidadInsumo,
			cantidad: sumaCantidad,
			costo: sumaCosto
		})
		.from(orden_entrega_lineas)
		.innerJoin(ordenes_entrega, eq(ordenes_entrega.id, orden_entrega_lineas.orden_entrega_id))
		.innerJoin(lugares, eq(lugares.id, ordenes_entrega.lugar_id))
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.innerJoin(insumos, eq(insumos.id, orden_entrega_lineas.insumo_id))
		.where(entregado(rango, filtros))
		.groupBy(lugares.id, contactos.id, insumos.id)
		.orderBy(asc(contactos.razon_social), asc(lugares.nombre), asc(nombreInsumo));

export async function consumoPorFecha(
	rango: Rango,
	agrupacion: Agrupacion,
	filtros: FiltrosConsumo,
	ejecutor: Ejecutor = db
) {
	return ejecutor
		.select({
			grupo: grupoDe(ordenes_entrega.entregada_at, agrupacion),
			entregas: countDistinct(ordenes_entrega.id),
			costo: sumaCosto
		})
		.from(orden_entrega_lineas)
		.innerJoin(ordenes_entrega, eq(ordenes_entrega.id, orden_entrega_lineas.orden_entrega_id))
		.innerJoin(lugares, eq(lugares.id, ordenes_entrega.lugar_id))
		.innerJoin(insumos, eq(insumos.id, orden_entrega_lineas.insumo_id))
		.where(entregado(rango, filtros))
		.groupBy(sql`1`);
}

export const lugaresConTope = (filtros: FiltrosConsumo, ejecutor: Ejecutor = db) =>
	ejecutor
		.select({ id: lugares.id, lugar: lugares.nombre, cliente: contactos.razon_social })
		.from(lugares)
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.where(and(gt(lugares.tope_mensual, 0), eq(lugares.activo, true), ...deLugares(filtros)));

export async function opcionesConsumo(ejecutor: Ejecutor = db) {
	const sitios = await ejecutor
		.select({
			id: lugares.id,
			nombre: lugares.nombre,
			cliente_id: contactos.id,
			cliente: contactos.razon_social
		})
		.from(lugares)
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.orderBy(asc(contactos.razon_social), asc(lugares.nombre));
	const entregados = await ejecutor
		.select({ id: insumos.id, nombre: nombreInsumo })
		.from(insumos)
		.where(
			inArray(
				insumos.id,
				ejecutor.select({ id: orden_entrega_lineas.insumo_id }).from(orden_entrega_lineas)
			)
		)
		.orderBy(asc(nombreInsumo));
	const clientes = new Map(sitios.map((sitio) => [sitio.cliente_id, sitio.cliente]));
	return {
		clientes: Array.from(clientes, ([id, nombre]) => ({ id, nombre })),
		lugares: sitios.map(({ id, nombre, cliente }) => ({ id, nombre: `${nombre} · ${cliente}` })),
		insumos: entregados
	};
}
