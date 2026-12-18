import {
	aliasedTable,
	and,
	eq,
	ilike,
	inArray,
	isNull,
	or,
	sql,
	type AnyColumn,
	type SQL
} from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	contactos,
	empleados,
	lineas_pedido,
	ordenes_fabricacion,
	pedidos,
	productos,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { condicionPeriodo, ordenSegun } from '#lib/server/listados.ts';
import { estadoDeOrden, ordenDeTrabajo, resumenOrdenes } from './fabricacion.server';
import type { FiltrosFabricacion } from './filtros';
import type { DestinoOrden, EntregaOrden, OrdenFabricacion } from './tipos';

export function consultaOrdenes() {
	const resumen = resumenOrdenes();
	const { estadoOrden, condicion } = estadoDeOrden(resumen);
	const productoStock = aliasedTable(productos, 'producto_stock');
	const consulta = db
		.select({
			id: ordenes_fabricacion.id,
			numero_orden: ordenes_fabricacion.id,
			nombre_trabajo: ordenes_fabricacion.nombre_trabajo,
			cantidad_total: ordenes_fabricacion.cantidad_total,
			prioridad: ordenes_fabricacion.prioridad,
			posicion: ordenes_fabricacion.posicion,
			fecha_inicio: ordenes_fabricacion.fecha_inicio,
			fecha_fin_estimada: ordenes_fabricacion.fecha_fin_estimada,
			asignado_a: ordenes_fabricacion.asignado_a,
			observaciones: ordenes_fabricacion.observaciones,
			es_para_stock: ordenes_fabricacion.es_para_stock,
			producto_id: ordenes_fabricacion.producto_id,
			linea_pedido_id: ordenes_fabricacion.linea_pedido_id,
			fecha_fin_real: ordenes_fabricacion.fecha_fin_real,
			created_at: ordenes_fabricacion.created_at,
			estado: {
				id: estadoOrden.id,
				nombre: estadoOrden.nombre,
				color: estadoOrden.color,
				es_final: estadoOrden.es_final
			},
			cantidad_producida: sql<number>`COALESCE(${resumen.terminadas}, 0)`,
			cliente_id: contactos.id,
			cliente_nombre: contactos.razon_social,
			pedido_id: pedidos.id,
			pedido_numero: pedidos.numero_pedido,
			tipo_trabajo: pedidos.tipo_trabajo,
			fecha_entrega_pedido: pedidos.fecha_entrega_prometida,
			producto_nombre: sql<string | null>`COALESCE(${productos.nombre}, ${productoStock.nombre})`,
			empleado_nombre: empleados.nombre,
			empleado_apellido: empleados.apellido,
			total_filas: sql<number>`count(*) over()::int`
		})
		.from(ordenes_fabricacion)
		.leftJoin(resumen, eq(resumen.orden_id, ordenes_fabricacion.id))
		.leftJoin(estadoOrden, condicion)
		.leftJoin(lineas_pedido, eq(ordenes_fabricacion.linea_pedido_id, lineas_pedido.id))
		.leftJoin(pedidos, eq(lineas_pedido.pedido_id, pedidos.id))
		.leftJoin(contactos, eq(pedidos.contacto_id, contactos.id))
		.leftJoin(productos, eq(lineas_pedido.producto_id, productos.id))
		.leftJoin(productoStock, eq(ordenes_fabricacion.producto_id, productoStock.id))
		.leftJoin(empleados, eq(ordenes_fabricacion.asignado_a, empleados.id));
	return { consulta, estadoOrden, productoStock };
}

export async function listarOrdenesFabricacion(
	filtros: Partial<FiltrosFabricacion> & {
		soloActivas?: boolean;
		limit?: number;
		estadoSlugs?: string[];
	}
) {
	const page = filtros.page ?? 1;
	const limit = filtros.limit ?? 50;
	const { consulta, estadoOrden, productoStock } = consultaOrdenes();
	const search = filtros.search?.trim();
	const termino = search ? `%${search}%` : undefined;
	const entrega = sql`coalesce(${ordenes_fabricacion.fecha_fin_estimada}, ${pedidos.fecha_entrega_prometida})`;
	const pendiente = sql`${ordenes_fabricacion.fecha_fin_real} is null and coalesce(not ${estadoOrden.es_final}, true)`;
	const condicionEntrega: Record<EntregaOrden, SQL> = {
		atrasadas: sql`${pendiente} and ${entrega} < now()`,
		proximas: sql`${pendiente} and ${entrega} between now() and now() + interval '7 days'`,
		sin_fecha: sql`${pendiente} and ${entrega} is null`,
		terminadas: sql`${ordenes_fabricacion.fecha_fin_real} is not null`
	};
	const condicionDestino: Record<DestinoOrden, SQL> = {
		pedido: sql`not ${ordenes_fabricacion.es_para_stock}`,
		stock: sql`${ordenes_fabricacion.es_para_stock}`
	};
	const columnas: Record<OrdenFabricacion, (AnyColumn | SQL)[]> = {
		orden: [ordenes_fabricacion.id],
		trabajo: [sql`lower(${ordenes_fabricacion.nombre_trabajo})`],
		estado: [estadoOrden.orden],
		prioridad: [ordenes_fabricacion.prioridad],
		responsable: [sql`lower(${empleados.nombre} || ' ' || coalesce(${empleados.apellido}, ''))`],
		inicio: [sql`coalesce(${ordenes_fabricacion.fecha_inicio}, ${ordenes_fabricacion.created_at})`],
		entrega: [sql`coalesce(${ordenes_fabricacion.fecha_fin_real}, ${entrega})`]
	};
	const responsables = filtros.responsables ?? [];

	const where = and(
		termino
			? or(
					ilike(ordenes_fabricacion.nombre_trabajo, termino),
					ilike(pedidos.numero_pedido, termino),
					ilike(contactos.razon_social, termino),
					ilike(productos.nombre, termino),
					ilike(productoStock.nombre, termino),
					/^\d+$/.test(search!)
						? sql`exists (select 1 from ${unidades_fabricacion} where ${unidades_fabricacion.orden_fabricacion_id} = ${ordenes_fabricacion.id} and ${unidades_fabricacion.numero} = ${Number(search)})`
						: undefined
				)
			: undefined,
		filtros.estados?.length ? inArray(estadoOrden.id, filtros.estados) : undefined,
		filtros.estadoSlugs?.length ? inArray(estadoOrden.slug, filtros.estadoSlugs) : undefined,
		responsables.length || filtros.sinResponsable
			? or(
					responsables.length ? inArray(ordenes_fabricacion.asignado_a, responsables) : undefined,
					filtros.sinResponsable ? isNull(ordenes_fabricacion.asignado_a) : undefined
				)
			: undefined,
		filtros.prioridades?.length
			? inArray(sql`coalesce(${ordenes_fabricacion.prioridad}, 0)`, filtros.prioridades)
			: undefined,
		filtros.destino ? condicionDestino[filtros.destino] : undefined,
		filtros.entrega ? condicionEntrega[filtros.entrega] : undefined,
		condicionPeriodo(
			sql`coalesce(${ordenes_fabricacion.fecha_inicio}, ${ordenes_fabricacion.created_at})`,
			filtros.fecha
		),
		filtros.soloActivas ? eq(estadoOrden.es_final, false) : undefined
	);

	const filas = await consulta
		.where(where)
		.orderBy(
			...(ordenSegun(columnas, filtros.sort, filtros.direction ?? 'asc') ?? []),
			...ordenDeTrabajo(estadoOrden)
		)
		.limit(limit)
		.offset((page - 1) * limit);
	const total = filas[0]?.total_filas ?? 0;

	return {
		ordenes: filas.map(
			({
				pedido_id,
				pedido_numero,
				empleado_nombre,
				empleado_apellido,
				total_filas,
				...orden
			}) => ({
				...orden,
				pedido: pedido_id ? { id: pedido_id, numero: pedido_numero } : null,
				empleado: empleado_nombre
					? { id: orden.asignado_a, nombre: empleado_nombre, apellido: empleado_apellido }
					: null
			})
		),
		total,
		totalPages: Math.ceil(total / limit),
		currentPage: page
	};
}
