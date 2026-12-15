import { fechaExcel, respuestaExcel, type ColumnaExcel } from '#lib/server/excel.ts';
import { getPendientesClientes } from '#lib/modulos/finanzas/cobranzas.remote.ts';
import { leerFiltrosClientes } from '#lib/modulos/finanzas/filtros.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof getPendientesClientes>>[number];

const DIA = 86_400_000;

export const GET: RequestHandler = async ({ url }) => {
	const filas = await getPendientesClientes(leerFiltrosClientes(url.searchParams));
	const ahora = Date.now();
	const columnas: ColumnaExcel<Fila>[] = [
		{ titulo: 'Cliente', valor: (f) => f.cliente, ancho: 34 },
		{ titulo: 'CUIT', valor: (f) => f.cuit ?? '', ancho: 15 },
		{ titulo: 'Comprobante', valor: (f) => f.codigo, ancho: 20 },
		{ titulo: 'Estado', valor: (f) => f.estado, ancho: 18 },
		{ titulo: 'Fecha', valor: (f) => fechaExcel(f.fecha), ancho: 11, fecha: true },
		{ titulo: 'Días', valor: (f) => Math.floor((ahora - f.fecha.getTime()) / DIA), ancho: 7 },
		{ titulo: 'Vencimiento', valor: (f) => fechaExcel(f.vencimiento), ancho: 12, fecha: true },
		{
			titulo: 'Entrega prometida',
			valor: (f) => fechaExcel(f.fecha_prometida),
			ancho: 17,
			fecha: true
		},
		{ titulo: 'Entregado el', valor: (f) => fechaExcel(f.fecha_entrega), ancho: 12, fecha: true },
		{ titulo: 'Moneda', valor: (f) => f.moneda, ancho: 8 },
		{ titulo: 'Total', valor: (f) => f.total, ancho: 15 },
		{ titulo: 'Saldo', valor: (f) => f.saldo, ancho: 15 }
	];
	return respuestaExcel(`saldos-clientes-${fechaInput()}`, 'Saldos', filas, columnas);
};
