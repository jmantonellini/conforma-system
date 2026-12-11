import { puedeVerImportes, requirePermission } from '$lib/server/auth/permissions';
import { fechaExcel, respuestaExcel, type ColumnaExcel } from '$lib/server/excel';
import { listarCotizaciones } from '$lib/modulos/cotizaciones/listado.server';
import { leerFiltrosCotizaciones } from '$lib/modulos/cotizaciones/filtros';
import { CANALES_COTIZACION } from '$lib/modulos/cotizaciones/canales';
import { ETIQUETA_TIPO_TRABAJO } from '$lib/modulos/ventas/trabajo';
import { fechaInput } from '$lib/utils/fechas';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof listarCotizaciones>>['data'][number];

export const GET: RequestHandler = async ({ url }) => {
	const user = await requirePermission('cotizaciones', 'view');
	const veImportes = await puedeVerImportes(user, 'cotizaciones');
	const { data } = await listarCotizaciones({
		...leerFiltrosCotizaciones(url.searchParams),
		page: 1,
		limit: 20000
	});

	const columnas: ColumnaExcel<Fila>[] = [
		{ titulo: 'Número', valor: (c) => c.numero_cotizacion },
		{ titulo: 'Fecha', valor: (c) => fechaExcel(c.created_at), ancho: 11, fecha: true },
		{ titulo: 'Cliente', valor: (c) => c.cliente_nombre, ancho: 32 },
		{ titulo: 'Canal', valor: (c) => CANALES_COTIZACION[c.canal] ?? c.canal },
		{ titulo: 'Tipo', valor: (c) => ETIQUETA_TIPO_TRABAJO[c.tipo_trabajo] },
		{ titulo: 'Estado', valor: (c) => c.estado_nombre },
		{
			titulo: 'Asignada a',
			valor: (c) => [c.asignado_nombre, c.asignado_apellido].filter(Boolean).join(' '),
			ancho: 22
		}
	];
	if (veImportes) {
		columnas.push(
			{ titulo: 'Moneda', valor: (c) => c.moneda, ancho: 8 },
			{ titulo: 'Total', valor: (c) => c.precio_total ?? '' }
		);
	}

	return respuestaExcel(`cotizaciones-${fechaInput()}`, 'Cotizaciones', data, columnas);
};
