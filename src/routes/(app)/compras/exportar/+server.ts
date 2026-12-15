import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { fechaExcel, respuestaExcel, type ColumnaExcel } from '#lib/server/excel.ts';
import { listarOrdenesCompra } from '#lib/modulos/compras/compras.server.ts';
import { leerFiltrosCompras } from '#lib/modulos/compras/filtros.ts';
import { ESTADO_ORDEN_COMPRA } from '#lib/modulos/compras/tipos.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof listarOrdenesCompra>>['data'][number];

export const GET: RequestHandler = async ({ url }) => {
	const user = await requirePermission('compras', 'view');
	const veImportes = await puedeVerImportes(user, 'compras');
	const { data } = await listarOrdenesCompra({
		...leerFiltrosCompras(url.searchParams),
		page: 1,
		limit: 20000
	});

	const columnas: ColumnaExcel<Fila>[] = [
		{ titulo: 'Orden', valor: (o) => o.codigo, ancho: 11 },
		{ titulo: 'Fecha', valor: (o) => fechaExcel(o.fecha), ancho: 11, fecha: true },
		{ titulo: 'Proveedor', valor: (o) => o.proveedor, ancho: 34 },
		{ titulo: 'Entrega', valor: (o) => fechaExcel(o.fecha_entrega), ancho: 11, fecha: true },
		{ titulo: 'Estado', valor: (o) => ESTADO_ORDEN_COMPRA[o.estado].nombre, ancho: 16 },
		{
			titulo: 'Responsable',
			valor: (o) => [o.responsable_nombre, o.responsable_apellido].filter(Boolean).join(' '),
			ancho: 22
		},
		{ titulo: 'Creada por', valor: (o) => o.creada_por ?? '', ancho: 16 },
		{ titulo: 'Renglones', valor: (o) => o.lineas },
		{ titulo: 'Observaciones', valor: (o) => o.observaciones ?? '', ancho: 30 }
	];
	if (veImportes) {
		columnas.push(
			{ titulo: 'Moneda', valor: (o) => o.moneda, ancho: 8 },
			{ titulo: 'Total', valor: (o) => o.total },
			{ titulo: 'Recibido', valor: (o) => o.recibido }
		);
	}

	return respuestaExcel(`ordenes-compra-${fechaInput()}`, 'Órdenes de compra', data, columnas);
};
