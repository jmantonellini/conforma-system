import * as v from 'valibot';
import { query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { ocultar, puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { listarEstados } from '#lib/server/estados.ts';
import { ORDEN_COTIZACIONES } from '#lib/modulos/cotizaciones/tipos.ts';
import { listarCotizaciones } from '#lib/modulos/cotizaciones/listado.server.ts';
import { direction } from '#lib/server/listados.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { TIPOS_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';
import { detalleCotizacion, historialCotizacion, notasCotizacion } from './consultas.server';

export const getCotizaciones = query(
	v.object({
		search: v.optional(v.string()),
		estados: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		asignadas: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		sinAsignar: v.optional(v.boolean()),
		canales: v.optional(v.array(v.string())),
		tipos: v.optional(v.array(v.picklist(TIPOS_TRABAJO))),
		monedas: v.optional(v.array(v.picklist(MONEDAS))),
		fecha: v.optional(v.string()),
		sort: v.optional(v.picklist(ORDEN_COTIZACIONES)),
		direction,
		page: v.optional(v.pipe(v.number(), v.toMinValue(1)), 1)
	}),
	async (filtros) => {
		const user = await requirePermission('cotizaciones', 'view');
		const veImportes = await puedeVerImportes(user, 'cotizaciones');
		const resultado = await listarCotizaciones({
			...filtros,
			sort: !veImportes && filtros.sort === 'total' ? undefined : filtros.sort
		});
		if (veImportes) return resultado;
		return {
			...resultado,
			totales: resultado.totales.map((fila) => ({ ...fila, importe: 0 })),
			data: resultado.data.map((cotizacion) => ocultar(cotizacion, ['precio_total']))
		};
	}
);

export const getCotizacionById = query(v.number(), async (id) => {
	const user = await requirePermission('cotizaciones', 'view');
	return detalleCotizacion(db, id, await puedeVerImportes(user, 'cotizaciones'));
});

export const getEstadosCotizacion = query(async () => {
	await requirePermission('cotizaciones', 'view');
	return listarEstados('cotizacion');
});

export const getHistorialCotizacion = query(v.number(), async (cotizacionId) => {
	await requirePermission('cotizaciones', 'view');
	return historialCotizacion(cotizacionId);
});

export const getNotasCotizacion = query(v.number(), async (cotizacionId) => {
	await requirePermission('cotizaciones', 'view');
	return notasCotizacion(db, cotizacionId);
});
