import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { query } from '$app/server';
import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { listarEstados } from '#lib/server/estados.ts';
import { listarAdjuntosRelacionados } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { DESTINOS_ORDEN, ENTREGAS_ORDEN, ORDEN_FABRICACION } from './tipos';
import { listarOrdenesFabricacion } from './listado.server';
import { detalleOrden, historialDeUnidades, listarUnidades } from './consultas.server';
import { direction } from '#lib/server/listados.ts';

export const getEstadosFabricacion = query(async () => {
	await requirePermission('fabricacion', 'view');
	return listarEstados('fabricacion');
});

export const getOrdenesFabricacion = query(
	v.object({
		search: v.optional(v.string()),
		estados: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		estadoSlugs: v.optional(v.array(v.string())),
		responsables: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		sinResponsable: v.optional(v.boolean()),
		prioridades: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		destino: v.optional(v.picklist(DESTINOS_ORDEN)),
		entrega: v.optional(v.picklist(ENTREGAS_ORDEN)),
		fecha: v.optional(v.string()),
		soloActivas: v.optional(v.boolean(), false),
		sort: v.optional(v.picklist(ORDEN_FABRICACION)),
		direction,
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1),
		limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
	}),
	async (filtros) => {
		await requirePermission('fabricacion', 'view');
		return listarOrdenesFabricacion(filtros);
	}
);

export const getOrdenFabricacion = query(v.number(), async (id) => {
	const usuario = await requirePermission('fabricacion', 'view');
	return detalleOrden(id, await puedeVerImportes(usuario, 'fabricacion'));
});

export const getHistorialUnidades = query(v.number(), async (ordenId) => {
	await requirePermission('fabricacion', 'view');
	return historialDeUnidades(ordenId);
});

export const getUnidadesFabricadas = query(
	v.object({
		search: v.optional(v.string()),
		producto_id: v.optional(v.number()),
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1),
		limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
	}),
	async (filtro) => {
		const user = await requirePermission('fabricacion', 'view');
		return listarUnidades(filtro, await puedeVerImportes(user, 'fabricacion'));
	}
);

export const getUnidadFabricada = query(v.number(), async (id) => {
	const user = await requirePermission('fabricacion', 'view');
	const {
		unidades: [unidad]
	} = await listarUnidades({ id, page: 1, limit: 1 }, await puedeVerImportes(user, 'fabricacion'));
	if (!unidad) error(404, 'Unidad no encontrada');
	const adjuntos = await listarAdjuntosRelacionados({ unidadIds: [id] });
	return { ...unidad, adjuntos };
});
