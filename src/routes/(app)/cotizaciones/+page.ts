import { leerFiltrosCotizaciones } from '#lib/modulos/cotizaciones/filtros.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ url }) => ({ filtros: leerFiltrosCotizaciones(url.searchParams) });
