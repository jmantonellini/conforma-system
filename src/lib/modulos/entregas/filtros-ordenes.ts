import type { ReadonlyURLSearchParams } from '$app/state';
import { idsUrl, opcionUrl, opcionesUrl, ordenUrl, paginaUrl } from '#lib/utils/filtros-url.ts';
import { ESTADOS_ENTREGA, ORDEN_ORDENES_ENTREGA } from './tipos';

export const NOTAS_ENTREGA = ['con'] as const;

export const leerFiltrosOrdenesEntrega = (params: ReadonlyURLSearchParams) => ({
	search: params.get('search') || undefined,
	estados: opcionesUrl(params, 'estado', ESTADOS_ENTREGA),
	fecha: params.get('fecha') || undefined,
	depositos: idsUrl(params, 'deposito'),
	supervisores: idsUrl(params, 'supervisor'),
	notas: opcionUrl(params, 'notas', NOTAS_ENTREGA),
	...ordenUrl(params, ORDEN_ORDENES_ENTREGA),
	page: paginaUrl(params)
});

export type FiltrosOrdenesEntrega = ReturnType<typeof leerFiltrosOrdenesEntrega>;
