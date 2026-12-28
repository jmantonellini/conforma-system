import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import {
	cotizaciones,
	estados,
	contactos,
	ordenes_fabricacion,
	unidades_fabricacion,
	lineas_pedido,
	pedidos,
	productos,
	insumos,
	nombreInsumo,
	pedido_insumos,
	transiciones_estado
} from '#lib/server/db/schema/index.ts';
import { aliasedTable, and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { historialEstados, listarEstados } from '#lib/server/estados.ts';
import { listarAdjuntosRelacionados } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { trabajosDeOrden } from '#lib/modulos/fabricacion/fabricacion.server.ts';
import { historialAuditoria } from '#lib/server/auditoria.ts';
import { motivoProductoFijo } from './edicion.server';
import {
	getAtributosCategoriaService,
	getProductoConRecetaService
} from '#lib/modulos/productos/productos.server.ts';
import type { MaterialSnapshot } from '#lib/modulos/ventas/tipos.ts';
import { agruparAtributos, gruposConValor } from '#lib/modulos/productos/atributos.ts';
import { DESTINOS_ORDEN, ENTREGAS_ORDEN, ORDEN_FABRICACION, etiquetaUnidad } from './tipos';
import { consultaOrdenes, listarOrdenesFabricacion } from './listado.server';
import { direction } from '#lib/server/listados.ts';

export const getEstadosFabricacion = query(async () => {
	await requirePermission('fabricacion', 'view');
	return listarEstados('fabricacion');
});

export const getOrdenesFabricacion = query(
	v.object({
		search: v.optional(v.string()),
		estados: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		estadoSlugs: v.optional(v.array(v.string())),
		responsables: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		sinResponsable: v.optional(v.boolean()),
		prioridades: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		destino: v.optional(v.picklist(DESTINOS_ORDEN)),
		entrega: v.optional(v.picklist(ENTREGAS_ORDEN)),
		fecha: v.optional(v.string()),
		soloActivas: v.optional(v.boolean(), false),
		sort: v.optional(v.picklist(ORDEN_FABRICACION)),
		direction,
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1),
		limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
	}),
	async (filtros) => {
		await requirePermission('fabricacion', 'view');
		return listarOrdenesFabricacion(filtros);
	}
);

export const getOrdenFabricacion = query(v.number(), async (id) => {
	const usuario = await requirePermission('fabricacion', 'view');
	const conImportes = await puedeVerImportes(usuario, 'fabricacion');
	const { consulta } = consultaOrdenes();
	const [orden] = await consulta.where(eq(ordenes_fabricacion.id, id));
	if (!orden) error(404, 'Orden no encontrada');

	const [trabajosBase, [cotizacion], unidades, transiciones] = await Promise.all([
		trabajosDeOrden(id),
		orden.pedido_id
			? db
					.select({ id: cotizaciones.id })
					.from(cotizaciones)
					.where(eq(cotizaciones.pedido_id, orden.pedido_id))
					.limit(1)
			: [],
		db
			.select({
				id: unidades_fabricacion.id,
				numero_serie: unidades_fabricacion.numero_serie,
				numero: unidades_fabricacion.numero,
				descripcion: unidades_fabricacion.descripcion,
				linea_pedido_id: unidades_fabricacion.linea_pedido_id,
				estado_id: unidades_fabricacion.estado_id,
				es_defectuoso: unidades_fabricacion.es_defectuoso,
				defecto_descripcion: unidades_fabricacion.defecto_descripcion,
				observaciones: unidades_fabricacion.observaciones,
				comentario_estado: unidades_fabricacion.comentario_estado,
				created_at: unidades_fabricacion.created_at,
				estado: estados
			})
			.from(unidades_fabricacion)
			.innerJoin(estados, eq(estados.id, unidades_fabricacion.estado_id))
			.where(eq(unidades_fabricacion.orden_fabricacion_id, id))
			.orderBy(unidades_fabricacion.id),
		db
			.select({ origen_id: transiciones_estado.estado_origen_id, destino: estados })
			.from(transiciones_estado)
			.innerJoin(estados, eq(estados.id, transiciones_estado.estado_destino_id))
			.where(eq(estados.flujo, 'fabricacion'))
			.orderBy(asc(estados.orden))
	]);

	const idsProductos = [
		...new Set(
			trabajosBase.flatMap((trabajo) => (trabajo.producto_id ? [trabajo.producto_id] : []))
		)
	];
	const productosTrabajo = idsProductos.length
		? await db
				.select({
					id: productos.id,
					nombre: productos.nombre,
					codigo: productos.codigo,
					categoria_id: productos.categoria_id,
					notas_fabricacion: productos.notas_fabricacion,
					atributos: productos.atributos
				})
				.from(productos)
				.where(inArray(productos.id, idsProductos))
		: [];
	const productoPorId = new Map(productosTrabajo.map((producto) => [producto.id, producto]));

	const material = (cantidadTrabajo: number) => (item: MaterialSnapshot) => ({
		...item,
		cantidad: item.cantidad * cantidadTrabajo,
		costo_unitario: conImportes ? item.costo_unitario : null,
		subtotal: conImportes
			? Number((item.cantidad * cantidadTrabajo * (item.costo_unitario ?? 0)).toFixed(2))
			: null
	});

	const [trabajos, insumosAdicionales, adjuntos] = await Promise.all([
		Promise.all(
			trabajosBase.map(async (trabajo) => {
				const producto = trabajo.producto_id ? productoPorId.get(trabajo.producto_id) : undefined;
				const [receta, definiciones] = await Promise.all([
					Array.isArray(trabajo.insumos_snapshot)
						? (trabajo.insumos_snapshot as MaterialSnapshot[])
						: trabajo.producto_id
							? getProductoConRecetaService(trabajo.producto_id).then(({ receta }) => receta)
							: [],
					getAtributosCategoriaService(producto?.categoria_id)
				]);
				return {
					linea_id: trabajo.linea_id,
					cantidad: trabajo.cantidad,
					producto_id: trabajo.producto_id,
					producto: producto
						? {
								id: producto.id,
								nombre: producto.nombre,
								codigo: producto.codigo,
								notas_fabricacion: producto.notas_fabricacion
							}
						: null,
					descripcion: trabajo.descripcion,
					atributos: gruposConValor(
						agruparAtributos(definiciones, { ...producto?.atributos, ...trabajo.atributos })
					),
					insumos_requeridos: (receta as MaterialSnapshot[]).map(material(trabajo.cantidad))
				};
			})
		),
		orden.pedido_id
			? db
					.select({
						id: pedido_insumos.id,
						insumo_id: pedido_insumos.insumo_id,
						codigo: insumos.codigo,
						nombre: nombreInsumo,
						cantidad: pedido_insumos.cantidad,
						unidad: pedido_insumos.unidad,
						costo_unitario: pedido_insumos.costo_unitario
					})
					.from(pedido_insumos)
					.innerJoin(insumos, eq(pedido_insumos.insumo_id, insumos.id))
					.where(eq(pedido_insumos.pedido_id, orden.pedido_id))
			: [],
		listarAdjuntosRelacionados({
			ordenIds: [id],
			unidadIds: unidades.map((unidad) => unidad.id),
			pedidoId: orden.pedido_id,
			cotizacionId: cotizacion?.id,
			productosPlanosIds: idsProductos
		})
	]);
	const motivoProducto = await motivoProductoFijo(id, orden.linea_pedido_id);

	const { pedido_id, pedido_numero, empleado_nombre, empleado_apellido, total_filas, ...datos } =
		orden;
	const principal = trabajos[0];
	const etiquetaTrabajo = new Map(
		trabajos.map((trabajo) => [
			trabajo.linea_id,
			[trabajo.producto?.codigo, trabajo.producto?.nombre ?? trabajo.descripcion]
				.filter(Boolean)
				.join(' · ') || 'Trabajo personalizado'
		])
	);
	return {
		...datos,
		pedido_id,
		pedido_numero,
		navegacion: { cotizacion_id: cotizacion?.id ?? null, pedido_id, orden_fabricacion_id: id },
		producto: principal?.producto ?? null,
		descripcion_producto: principal?.descripcion ?? null,
		producto_trabajo_id: principal?.producto_id ?? null,
		motivo_producto_fijo: motivoProducto,
		trabajos,
		insumos_adicionales: insumosAdicionales.map((item) => ({
			...item,
			costo_unitario: conImportes ? item.costo_unitario : null
		})),
		adjuntos,
		empleado: empleado_nombre ? { nombre: empleado_nombre, apellido: empleado_apellido } : null,
		unidades: unidades.map((unidad) => ({
			...unidad,
			trabajo: trabajos.length > 1 ? (etiquetaTrabajo.get(unidad.linea_pedido_id) ?? null) : null,
			transiciones_disponibles: transiciones
				.filter((transicion) => transicion.origen_id === unidad.estado_id)
				.map((transicion) => transicion.destino),
			esta_pausada: unidad.estado.slug === 'pausado'
		}))
	};
});

export const getHistorialUnidades = query(v.number(), async (ordenId) => {
	await requirePermission('fabricacion', 'view');
	const unidades = await db
		.select({
			id: unidades_fabricacion.id,
			numero_serie: unidades_fabricacion.numero_serie,
			numero: unidades_fabricacion.numero
		})
		.from(unidades_fabricacion)
		.where(eq(unidades_fabricacion.orden_fabricacion_id, ordenId));

	const series = new Map(unidades.map((unidad) => [unidad.id, etiquetaUnidad(unidad)]));
	const [historial, auditoria] = await Promise.all([
		series.size ? historialEstados('fabricacion', [...series.keys()]) : [],
		historialAuditoria('orden_fabricacion', [ordenId])
	]);
	return [
		...historial.map(({ entidad_id, ...log }) => ({
			...log,
			id: `estado-${log.id}`,
			unidad: series.get(entidad_id)
		})),
		...auditoria.map((registro) => ({
			id: `auditoria-${registro.id}`,
			fecha: registro.fecha,
			titulo: registro.titulo,
			detalle: registro.detalle,
			empleado: registro.empleado
		}))
	].sort((a, b) => new Date(b.fecha ?? 0).getTime() - new Date(a.fecha ?? 0).getTime());
});

type FiltroUnidades = {
	search?: string;
	producto_id?: number;
	id?: number;
	page: number;
	limit: number;
};

async function listarUnidades(
	user: Awaited<ReturnType<typeof requirePermission>>,
	{ search, producto_id, id, page, limit }: FiltroUnidades
) {
	const conImportes = await puedeVerImportes(user, 'fabricacion');
	const clienteUnidad = aliasedTable(contactos, 'cliente_unidad');
	const productoStock = aliasedTable(productos, 'producto_stock');
	const productoUnidad = aliasedTable(productos, 'producto_unidad');
	const productoId = sql<
		number | null
	>`COALESCE(${unidades_fabricacion.producto_id}, ${lineas_pedido.producto_id}, ${ordenes_fabricacion.producto_id})`;
	const descripcion = sql<string>`COALESCE(${unidades_fabricacion.descripcion}, ${ordenes_fabricacion.nombre_trabajo})`;
	const cliente = sql<
		string | null
	>`COALESCE(${clienteUnidad.razon_social}, ${contactos.razon_social})`;
	const productoNombre = sql<
		string | null
	>`COALESCE(${productoUnidad.nombre}, ${productos.nombre}, ${productoStock.nombre})`;
	const precioUsd = sql<number | null>`CASE
		WHEN ${pedidos.moneda} = 'USD' THEN ${lineas_pedido.precio_unitario}
		ELSE ${lineas_pedido.precio_unitario} / NULLIF(${pedidos.tipo_cambio}, 0)
	END`.mapWith(Number);
	const fecha = sql<Date | null>`COALESCE(${unidades_fabricacion.fecha_fabricacion}, ${ordenes_fabricacion.fecha_fin_real}, ${ordenes_fabricacion.created_at})`;
	const termino = search?.trim();
	const filtroBusqueda = termino
		? /^\d+$/.test(termino)
			? or(
					eq(unidades_fabricacion.numero, Number(termino)),
					eq(ordenes_fabricacion.id, Number(termino))
				)
			: and(
					...termino
						.split(/\s+/)
						.map((palabra) => palabra.replace(/[^\p{L}\p{N}]/gu, ''))
						.filter(Boolean)
						.map(
							(palabra) =>
								sql`regexp_replace(concat_ws(' ', ${descripcion}, ${cliente}, ${productoNombre}, ${unidades_fabricacion.observaciones}), '[^[:alnum:]]', '', 'g') ilike ${`%${palabra}%`}`
						)
				)
		: undefined;

	const filas = await db
		.select({
			id: unidades_fabricacion.id,
			numero: unidades_fabricacion.numero,
			numero_serie: unidades_fabricacion.numero_serie,
			adjuntos: sql<number>`(SELECT count(*)::int FROM adjuntos a WHERE a.unidad_fabricacion_id = ${unidades_fabricacion.id})`,
			descripcion,
			observaciones: unidades_fabricacion.observaciones,
			fecha,
			cliente,
			producto: productoNombre,
			producto_id: productoId,
			precio_usd: precioUsd,
			orden_id: ordenes_fabricacion.id,
			pedido_id: pedidos.id,
			pedido_numero: pedidos.numero_pedido,
			estado: { nombre: estados.nombre, color: estados.color, es_final: estados.es_final },
			total_filas: sql<number>`count(*) over()::int`
		})
		.from(unidades_fabricacion)
		.innerJoin(estados, eq(estados.id, unidades_fabricacion.estado_id))
		.leftJoin(
			ordenes_fabricacion,
			eq(ordenes_fabricacion.id, unidades_fabricacion.orden_fabricacion_id)
		)
		.leftJoin(
			lineas_pedido,
			sql`${lineas_pedido.id} = coalesce(${unidades_fabricacion.linea_pedido_id}, ${ordenes_fabricacion.linea_pedido_id})`
		)
		.leftJoin(
			pedidos,
			eq(pedidos.id, sql`COALESCE(${lineas_pedido.pedido_id}, ${unidades_fabricacion.pedido_id})`)
		)
		.leftJoin(contactos, eq(contactos.id, pedidos.contacto_id))
		.leftJoin(clienteUnidad, eq(clienteUnidad.id, unidades_fabricacion.contacto_id))
		.leftJoin(productos, eq(productos.id, lineas_pedido.producto_id))
		.leftJoin(productoStock, eq(productoStock.id, ordenes_fabricacion.producto_id))
		.leftJoin(productoUnidad, eq(productoUnidad.id, unidades_fabricacion.producto_id))
		.where(
			and(
				id
					? eq(unidades_fabricacion.id, id)
					: producto_id
						? eq(productoId, producto_id)
						: sql`${unidades_fabricacion.numero} IS NOT NULL`,
				filtroBusqueda
			)
		)
		.orderBy(
			sql`${unidades_fabricacion.numero} DESC NULLS LAST`,
			desc(fecha),
			desc(unidades_fabricacion.id)
		)
		.limit(limit)
		.offset((page - 1) * limit);
	const total = filas[0]?.total_filas ?? 0;
	return {
		unidades: filas.map(({ total_filas, precio_usd, ...fila }) => ({
			...fila,
			precio_usd: conImportes && precio_usd > 0 ? precio_usd : null
		})),
		total,
		totalPages: Math.ceil(total / limit),
		currentPage: page
	};
}

export const getUnidadesFabricadas = query(
	v.object({
		search: v.optional(v.string()),
		producto_id: v.optional(v.number()),
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1),
		limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
	}),
	async (filtro) => listarUnidades(await requirePermission('fabricacion', 'view'), filtro)
);

export const getUnidadFabricada = query(v.number(), async (id) => {
	const user = await requirePermission('fabricacion', 'view');
	const {
		unidades: [unidad]
	} = await listarUnidades(user, { id, page: 1, limit: 1 });
	if (!unidad) error(404, 'Unidad no encontrada');
	const adjuntos = await listarAdjuntosRelacionados({ unidadIds: [id] });
	return { ...unidad, adjuntos };
});
