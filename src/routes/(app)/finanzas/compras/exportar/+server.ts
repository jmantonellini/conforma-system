import { fechaExcel, respuestaExcel, type ColumnaExcel } from '#lib/server/excel.ts';
import { getComprobantes } from '#lib/modulos/finanzas/compras.remote.ts';
import { leerFiltrosCompras } from '#lib/modulos/finanzas/filtros.ts';
import { ETIQUETA_CATEGORIA, esNotaCredito } from '#lib/modulos/finanzas/tipos.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof getComprobantes>>['data'][number];

export const GET: RequestHandler = async ({ url }) => {
	const { data } = await getComprobantes({
		...leerFiltrosCompras(url.searchParams),
		pagina: 1,
		exportar: true
	});
	const signo = (c: Fila) => (esNotaCredito(c.tipo) ? -1 : 1);

	const columnas: ColumnaExcel<Fila>[] = [
		{ titulo: 'Fecha', valor: (c) => fechaExcel(c.fecha), ancho: 11, fecha: true },
		{ titulo: 'Comprobante', valor: (c) => c.codigo, ancho: 20 },
		{ titulo: 'Proveedor', valor: (c) => c.proveedor, ancho: 34 },
		{ titulo: 'Detalle', valor: (c) => c.descripcion ?? '', ancho: 30 },
		{ titulo: 'Categoría', valor: (c) => ETIQUETA_CATEGORIA[c.categoria], ancho: 16 },
		{
			titulo: 'Vencimiento',
			valor: (c) => fechaExcel(c.fecha_vencimiento),
			ancho: 11,
			fecha: true
		},
		{ titulo: 'Anulado', valor: (c) => (c.anulado ? 'Sí' : '') },
		{ titulo: 'Moneda', valor: (c) => c.moneda, ancho: 8 },
		{ titulo: 'Total', valor: (c) => c.total * signo(c) },
		{ titulo: 'Saldo', valor: (c) => (c.anulado ? 0 : c.saldo * signo(c)) }
	];

	return respuestaExcel(`compras-${fechaInput()}`, 'Compras', data, columnas);
};
