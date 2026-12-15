import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { fechaExcel, respuestaExcel, type ColumnaExcel } from '#lib/server/excel.ts';
import { getPedidosListado } from '#lib/modulos/pedidos/pedidos.server.ts';
import { leerFiltrosPedidos } from '#lib/modulos/pedidos/filtros.ts';
import { ETIQUETA_TIPO_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof getPedidosListado>>['data'][number];

export const GET: RequestHandler = async ({ url }) => {
	const user = await requirePermission('pedidos', 'view');
	const veImportes = await puedeVerImportes(user, 'pedidos');
	const filtros = leerFiltrosPedidos(url.searchParams);
	const { data } = await getPedidosListado({
		...filtros,
		cobro: veImportes ? filtros.cobro : undefined,
		page: 1,
		limit: 20000
	});

	const columnas: ColumnaExcel<Fila>[] = [
		{ titulo: 'Pedido', valor: (p) => p.numero_pedido },
		{ titulo: 'Fecha', valor: (p) => fechaExcel(p.fecha_pedido), ancho: 11, fecha: true },
		{ titulo: 'Cliente', valor: (p) => p.cliente_nombre, ancho: 32 },
		{ titulo: 'Distribuidor', valor: (p) => p.distribuidor_nombre, ancho: 24 },
		{ titulo: 'Tipo', valor: (p) => ETIQUETA_TIPO_TRABAJO[p.tipo_trabajo] },
		{ titulo: 'Estado', valor: (p) => p.estado_nombre },
		{ titulo: 'Primer artículo', valor: (p) => p.primer_articulo, ancho: 32 },
		{ titulo: 'Unidades', valor: (p) => p.articulos, ancho: 9 },
		{ titulo: 'Terminadas', valor: (p) => p.unidades?.terminadas ?? 0, ancho: 10 },
		{ titulo: 'A fabricar', valor: (p) => p.unidades?.total ?? 0, ancho: 10 },
		{
			titulo: 'Entrega prometida',
			valor: (p) => fechaExcel(p.fecha_entrega),
			ancho: 11,
			fecha: true
		},
		{ titulo: 'Entregado', valor: (p) => fechaExcel(p.fecha_entrega_real), ancho: 11, fecha: true }
	];
	if (veImportes) {
		columnas.push(
			{ titulo: 'Moneda', valor: (p) => p.moneda, ancho: 8 },
			{ titulo: 'Total', valor: (p) => p.total ?? 0 },
			{ titulo: 'Cobrado', valor: (p) => p.pagado ?? 0 },
			{ titulo: 'Saldo', valor: (p) => (p.total ?? 0) - (p.pagado ?? 0) }
		);
	}

	return respuestaExcel(`pedidos-${fechaInput()}`, 'Pedidos', data, columnas);
};
