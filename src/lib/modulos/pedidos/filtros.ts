import type { ReadonlyURLSearchParams } from '$app/state';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { TIPOS_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';
import { idsUrl, opcionUrl, opcionesUrl, ordenUrl, paginaUrl } from '#lib/utils/filtros-url.ts';
import { FILTRO_COBRO_PEDIDOS, FILTRO_ENTREGA_PEDIDOS, ORDEN_PEDIDOS } from './tipos';

export const leerFiltrosPedidos = (params: ReadonlyURLSearchParams) => ({
	search: params.get('search') || undefined,
	estados: idsUrl(params, 'estado'),
	tipos: opcionesUrl(params, 'tipo', TIPOS_TRABAJO),
	monedas: opcionesUrl(params, 'moneda', MONEDAS),
	fecha: params.get('fecha') || undefined,
	entrega: opcionUrl(
		params,
		'entrega',
		FILTRO_ENTREGA_PEDIDOS.map((filtro) => filtro.valor)
	),
	cobro: opcionUrl(
		params,
		'cobro',
		FILTRO_COBRO_PEDIDOS.map((filtro) => filtro.valor)
	),
	...ordenUrl(params, ORDEN_PEDIDOS),
	page: paginaUrl(params)
});
