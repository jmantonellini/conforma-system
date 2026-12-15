import type { ReadonlyURLSearchParams } from '$app/state';
import { MONEDAS } from '#lib/utils/moneda.ts';
import {
	idsUrl,
	listaUrl,
	opcionUrl,
	opcionesUrl,
	ordenUrl,
	paginaUrl
} from '#lib/utils/filtros-url.ts';
import {
	ENTREGAS_COMPRA,
	ESTADOS_ORDEN_COMPRA,
	ORDEN_ORDENES_COMPRA,
	SIN_RESPONSABLE
} from './tipos';

export const leerFiltrosCompras = (params: ReadonlyURLSearchParams) => ({
	search: params.get('search') || undefined,
	estados: opcionesUrl(params, 'estado', ESTADOS_ORDEN_COMPRA),
	responsables: idsUrl(params, 'responsable'),
	sinResponsable: listaUrl(params, 'responsable').includes(SIN_RESPONSABLE),
	entrega: opcionUrl(params, 'entrega', ENTREGAS_COMPRA),
	monedas: opcionesUrl(params, 'moneda', MONEDAS),
	fecha: params.get('fecha') || undefined,
	...ordenUrl(params, ORDEN_ORDENES_COMPRA),
	page: paginaUrl(params)
});

export type FiltrosCompras = ReturnType<typeof leerFiltrosCompras>;
