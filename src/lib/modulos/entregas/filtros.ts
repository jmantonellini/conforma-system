import type { ReadonlyURLSearchParams } from '$app/state';
import { idsUrl, opcionUrl, ordenUrl, paginaUrl } from '#lib/utils/filtros-url.ts';

export const ORDEN_LUGARES = ['nombre', 'cliente', 'deposito'] as const;
export const ESTADOS_LUGAR = ['activos', 'inactivos'] as const;

export const leerFiltrosLugares = (params: ReadonlyURLSearchParams) => ({
	search: params.get('search') || undefined,
	estado: opcionUrl(params, 'estado', ESTADOS_LUGAR),
	depositos: idsUrl(params, 'deposito'),
	responsables: idsUrl(params, 'supervisor'),
	...ordenUrl(params, ORDEN_LUGARES),
	page: paginaUrl(params)
});

export type FiltrosLugares = ReturnType<typeof leerFiltrosLugares>;
