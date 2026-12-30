import { requirePermission } from '#lib/server/auth/permissions.ts';
import { fechaExcel, respuestaExcel, type ColumnaExcel } from '#lib/server/excel.ts';
import { listarFacturas } from '#lib/modulos/finanzas/facturas-listado.server.ts';
import {
	CLASES_FACTURA,
	ESTADO_FACTURA,
	ORDEN_FACTURAS,
	claseFactura
} from '#lib/modulos/finanzas/tipos.ts';
import { idsUrl, opcionUrl, ordenUrl } from '#lib/utils/filtros-url.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof listarFacturas>>['data'][number];

export const GET: RequestHandler = async ({ url }) => {
	await requirePermission('finanzas', 'view');
	const params = url.searchParams;
	const { data } = await listarFacturas({
		busqueda: params.get('search') ?? '',
		clase: opcionUrl(params, 'clase', CLASES_FACTURA) ?? 'todas',
		fecha: params.get('fecha') || undefined,
		puntos: idsUrl(params, 'sede'),
		...ordenUrl(params, ORDEN_FACTURAS),
		pagina: 1,
		limite: 20000
	});
	const firmado = (f: Fila, valor: number) => (claseFactura(f.tipo) === 'credito' ? -valor : valor);

	const columnas: ColumnaExcel<Fila>[] = [
		{ titulo: 'Comprobante', valor: (f) => f.codigo, ancho: 20 },
		{ titulo: 'Fecha', valor: (f) => fechaExcel(f.fecha), ancho: 11, fecha: true },
		{ titulo: 'Cliente', valor: (f) => f.cliente, ancho: 34 },
		{ titulo: 'CUIT / DNI', valor: (f) => f.documento, ancho: 15 },
		{ titulo: 'Pedido', valor: (f) => f.pedido ?? '' },
		{ titulo: 'Estado', valor: (f) => ESTADO_FACTURA[f.estado].nombre },
		{ titulo: 'Neto', valor: (f) => firmado(f, f.neto) },
		{ titulo: 'IVA', valor: (f) => firmado(f, f.iva) },
		{ titulo: 'Total', valor: (f) => firmado(f, f.total) }
	];

	return respuestaExcel(`facturas-${fechaInput()}`, 'Facturas', data, columnas);
};
