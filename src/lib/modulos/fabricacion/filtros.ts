import type { ReadonlyURLSearchParams } from '$app/state';
import { idsUrl, listaUrl, opcionUrl, ordenUrl, paginaUrl } from '#lib/utils/filtros-url.ts';
import { DESTINOS_ORDEN, ENTREGAS_ORDEN, ORDEN_FABRICACION, SIN_RESPONSABLE } from './tipos';

export const leerFiltrosFabricacion = (params: ReadonlyURLSearchParams) => ({
	search: params.get('search') || undefined,
	estados: idsUrl(params, 'estado'),
	responsables: idsUrl(params, 'responsable'),
	sinResponsable: listaUrl(params, 'responsable').includes(SIN_RESPONSABLE),
	prioridades: listaUrl(params, 'prioridad')
		.map(Number)
		.filter((prioridad) => [0, 1, 2].includes(prioridad)),
	destino: opcionUrl(params, 'destino', DESTINOS_ORDEN),
	entrega: opcionUrl(params, 'entrega', ENTREGAS_ORDEN),
	fecha: params.get('fecha') || undefined,
	...ordenUrl(params, ORDEN_FABRICACION),
	page: paginaUrl(params)
});

export type FiltrosFabricacion = ReturnType<typeof leerFiltrosFabricacion>;
