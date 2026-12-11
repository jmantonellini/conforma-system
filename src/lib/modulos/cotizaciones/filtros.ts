import { MONEDAS } from '$lib/utils/moneda';
import { TIPOS_TRABAJO } from '$lib/modulos/ventas/trabajo';
import { idsUrl, listaUrl, opcionesUrl, ordenUrl, paginaUrl } from '$lib/utils/filtros-url';
import { CANALES_COTIZACION } from './canales';
import { ORDEN_COTIZACIONES, SIN_ASIGNAR } from './tipos';

export const leerFiltrosCotizaciones = (params: URLSearchParams) => ({
	search: params.get('search') || undefined,
	estados: idsUrl(params, 'estado'),
	asignadas: idsUrl(params, 'asignada'),
	sinAsignar: listaUrl(params, 'asignada').includes(SIN_ASIGNAR),
	canales: opcionesUrl(params, 'canal', Object.keys(CANALES_COTIZACION)),
	tipos: opcionesUrl(params, 'tipo', TIPOS_TRABAJO),
	monedas: opcionesUrl(params, 'moneda', MONEDAS),
	fecha: params.get('fecha') || undefined,
	...ordenUrl(params, ORDEN_COTIZACIONES),
	page: paginaUrl(params)
});

export type FiltrosCotizaciones = ReturnType<typeof leerFiltrosCotizaciones> & { limit?: number };
