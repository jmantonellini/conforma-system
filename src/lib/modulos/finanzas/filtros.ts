import { MONEDAS } from '$lib/utils/moneda';
import { opcionUrl, opcionesUrl, ordenUrl, paginaUrl } from '$lib/utils/filtros-url';
import {
	CATEGORIAS_COMPRA,
	ORDEN_COMPRAS,
	ORDEN_ORDENES_PAGO,
	ORDEN_RECIBOS,
	TIPOS_MEDIO,
	TIPOS_MEDIO_PAGO
} from './tipos';

const comunes = (params: URLSearchParams) => ({
	busqueda: params.get('search') ?? '',
	monedas: opcionesUrl(params, 'moneda', MONEDAS),
	fecha: params.get('fecha') || undefined,
	pagina: paginaUrl(params)
});

export const leerFiltrosCompras = (params: URLSearchParams) => ({
	...comunes(params),
	estado: opcionUrl(params, 'estado', ['todos', 'pendientes', 'vencidos'] as const) ?? 'todos',
	categorias: opcionesUrl(params, 'categoria', CATEGORIAS_COMPRA),
	...ordenUrl(params, ORDEN_COMPRAS)
});

export const leerFiltrosRecibos = (params: URLSearchParams) => ({
	...comunes(params),
	medios: opcionesUrl(params, 'medio', TIPOS_MEDIO),
	...ordenUrl(params, ORDEN_RECIBOS)
});

export const leerFiltrosOrdenesPago = (params: URLSearchParams) => ({
	...comunes(params),
	medios: opcionesUrl(params, 'medio', TIPOS_MEDIO_PAGO),
	...ordenUrl(params, ORDEN_ORDENES_PAGO)
});
