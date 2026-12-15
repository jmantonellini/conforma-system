import { fechaExcel, respuestaExcel, type ColumnaExcel } from '#lib/server/excel.ts';
import { getOrdenesPago } from '#lib/modulos/finanzas/pagos.remote.ts';
import { leerFiltrosOrdenesPago } from '#lib/modulos/finanzas/filtros.ts';
import { ETIQUETA_MEDIO_PAGO, type TipoMedioPago } from '#lib/modulos/finanzas/tipos.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof getOrdenesPago>>['data'][number];

export const GET: RequestHandler = async ({ url }) => {
	const { data } = await getOrdenesPago({
		...leerFiltrosOrdenesPago(url.searchParams),
		pagina: 1,
		exportar: true
	});

	const columnas: ColumnaExcel<Fila>[] = [
		{ titulo: 'Orden', valor: (o) => o.codigo, ancho: 14 },
		{ titulo: 'Fecha', valor: (o) => fechaExcel(o.fecha), ancho: 11, fecha: true },
		{ titulo: 'Proveedor', valor: (o) => o.proveedor, ancho: 34 },
		{
			titulo: 'Medios',
			valor: (o) => o.medios.map((tipo) => ETIQUETA_MEDIO_PAGO[tipo as TipoMedioPago]).join(', '),
			ancho: 24
		},
		{ titulo: 'Anulada', valor: (o) => (o.anulado ? 'Sí' : '') },
		{ titulo: 'Moneda', valor: (o) => o.moneda, ancho: 8 },
		{ titulo: 'Retención', valor: (o) => o.retenido },
		{ titulo: 'Total', valor: (o) => o.total }
	];

	return respuestaExcel(`pagos-${fechaInput()}`, 'Pagos', data, columnas);
};
