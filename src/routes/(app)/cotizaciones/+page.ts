import { leerFiltrosCotizaciones } from '$lib/modulos/cotizaciones/filtros';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ url }) => ({ filtros: leerFiltrosCotizaciones(url.searchParams) });
