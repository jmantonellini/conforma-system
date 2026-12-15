import { fechaExcel, respuestaExcel, type ColumnaExcel } from '#lib/server/excel.ts';
import { getRecibos } from '#lib/modulos/finanzas/cobranzas.remote.ts';
import { leerFiltrosRecibos } from '#lib/modulos/finanzas/filtros.ts';
import { ETIQUETA_MEDIO, type TipoMedio } from '#lib/modulos/finanzas/tipos.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof getRecibos>>['data'][number];

export const GET: RequestHandler = async ({ url }) => {
	const { data } = await getRecibos({
		...leerFiltrosRecibos(url.searchParams),
		pagina: 1,
		exportar: true
	});

	const columnas: ColumnaExcel<Fila>[] = [
		{ titulo: 'Recibo', valor: (r) => r.codigo, ancho: 14 },
		{ titulo: 'Fecha', valor: (r) => fechaExcel(r.fecha), ancho: 11, fecha: true },
		{ titulo: 'Cliente', valor: (r) => r.cliente, ancho: 34 },
		{ titulo: 'Comprobante externo', valor: (r) => r.comprobante_externo ?? '', ancho: 18 },
		{
			titulo: 'Medios',
			valor: (r) => r.medios.map((tipo) => ETIQUETA_MEDIO[tipo as TipoMedio]).join(', '),
			ancho: 24
		},
		{ titulo: 'Anulado', valor: (r) => (r.anulado ? 'Sí' : '') },
		{ titulo: 'Moneda', valor: (r) => r.moneda, ancho: 8 },
		{ titulo: 'Total', valor: (r) => r.total },
		{ titulo: 'A cuenta', valor: (r) => (r.anulado ? 0 : Math.max(0, r.total - r.imputado)) }
	];

	return respuestaExcel(`cobranzas-${fechaInput()}`, 'Cobranzas', data, columnas);
};
