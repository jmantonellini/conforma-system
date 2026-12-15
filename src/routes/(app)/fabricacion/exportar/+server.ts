import { requirePermission } from '#lib/server/auth/permissions.ts';
import { fechaExcel, respuestaExcel, type ColumnaExcel } from '#lib/server/excel.ts';
import { listarOrdenesFabricacion } from '#lib/modulos/fabricacion/listado.server.ts';
import { leerFiltrosFabricacion } from '#lib/modulos/fabricacion/filtros.ts';
import { ETIQUETA_PRIORIDAD } from '#lib/modulos/fabricacion/tipos.ts';
import { ETIQUETA_TIPO_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof listarOrdenesFabricacion>>['ordenes'][number];

export const GET: RequestHandler = async ({ url }) => {
	await requirePermission('fabricacion', 'view');
	const { ordenes } = await listarOrdenesFabricacion({
		...leerFiltrosFabricacion(url.searchParams),
		page: 1,
		limit: 20000
	});

	const columnas: ColumnaExcel<Fila>[] = [
		{ titulo: 'Orden', valor: (o) => `OF-${o.id}`, ancho: 10 },
		{ titulo: 'Trabajo', valor: (o) => o.nombre_trabajo, ancho: 36 },
		{ titulo: 'Producto', valor: (o) => o.producto_nombre ?? '', ancho: 28 },
		{ titulo: 'Destino', valor: (o) => (o.es_para_stock ? 'Stock' : 'Pedido') },
		{ titulo: 'Pedido', valor: (o) => o.pedido?.numero ?? '' },
		{ titulo: 'Cliente', valor: (o) => o.cliente_nombre ?? '', ancho: 30 },
		{
			titulo: 'Tipo',
			valor: (o) => (o.tipo_trabajo ? ETIQUETA_TIPO_TRABAJO[o.tipo_trabajo] : '')
		},
		{ titulo: 'Estado', valor: (o) => o.estado?.nombre ?? '' },
		{ titulo: 'Prioridad', valor: (o) => ETIQUETA_PRIORIDAD[o.prioridad ?? 0].nombre },
		{
			titulo: 'Responsable',
			valor: (o) => [o.empleado?.nombre, o.empleado?.apellido].filter(Boolean).join(' '),
			ancho: 22
		},
		{ titulo: 'Producidas', valor: (o) => o.cantidad_producida },
		{ titulo: 'Total', valor: (o) => o.cantidad_total },
		{
			titulo: 'Inicio',
			valor: (o) => fechaExcel(o.fecha_inicio ?? o.created_at),
			ancho: 11,
			fecha: true
		},
		{
			titulo: 'Entrega estimada',
			valor: (o) => fechaExcel(o.fecha_fin_estimada),
			ancho: 11,
			fecha: true
		},
		{ titulo: 'Terminada', valor: (o) => fechaExcel(o.fecha_fin_real), ancho: 11, fecha: true }
	];

	return respuestaExcel(`fabricacion-${fechaInput()}`, 'Fabricación', ordenes, columnas);
};
