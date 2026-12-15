import { aliasedTable, and, asc, eq, inArray, not, sql } from 'drizzle-orm';
import { query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import {
	categorias_competencia,
	contactos,
	empleados,
	estados,
	lineas_pedido,
	marcas,
	modelos,
	ordenes_fabricacion,
	pedidos,
	productos,
	tipos_vehiculo,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { formatearAnios } from '#lib/modulos/productos/anios.ts';
import { ETIQUETA_TIPO_PIEZA, type TipoPieza } from '#lib/modulos/productos/tipos.ts';
import type { TipoTrabajo } from '#lib/modulos/ventas/trabajo.ts';
import {
	estadoDeOrden,
	lineaTieneOrden,
	ordenDeTrabajo,
	resumenOrdenes
} from './fabricacion.server';

const PEDIDOS_SIN_EMPEZAR = ['pendiente', 'preparando_material', 'en_produccion', 'demorado'];
const estadoPedido = aliasedTable(estados, 'estado_pedido');

const columnasComunes = {
	personalizada: lineas_pedido.descripcion_personalizada,
	producto: productos.nombre,
	tipo_pieza: productos.tipo_pieza,
	anio_desde: productos.anio_desde,
	anio_hasta: productos.anio_hasta,
	marca: marcas.nombre,
	modelo: modelos.nombre,
	vehiculo: tipos_vehiculo.nombre,
	competencia: categorias_competencia.nombre,
	pedido_id: pedidos.id,
	pedido_numero: pedidos.numero_pedido,
	fecha_pedido: pedidos.fecha_pedido,
	entrega_prometida: pedidos.fecha_entrega_prometida,
	tipo_trabajo: pedidos.tipo_trabajo,
	cliente: contactos.razon_social
};

type Comunes = {
	personalizada: string | null;
	producto: string | null;
	tipo_pieza: TipoPieza | null;
	anio_desde: number | null;
	anio_hasta: number | null;
	marca: string | null;
	modelo: string | null;
	vehiculo: string | null;
	competencia: string | null;
	pedido_id: number | null;
	pedido_numero: string | null;
	fecha_pedido: Date | null;
	entrega_prometida: Date | null;
	tipo_trabajo: TipoTrabajo | null;
	cliente: string | null;
};

function detalleProducto(fila: Comunes) {
	const nombre = (fila.producto ?? '').toLowerCase();
	return [
		fila.tipo_pieza ? ETIQUETA_TIPO_PIEZA[fila.tipo_pieza] : null,
		fila.marca,
		fila.modelo,
		formatearAnios(fila.anio_desde, fila.anio_hasta) || null,
		fila.competencia,
		fila.marca ? null : fila.vehiculo
	]
		.filter((parte): parte is string => !!parte && !nombre.includes(parte.toLowerCase()))
		.join(' · ');
}

async function ordenesSinTerminar() {
	const resumen = resumenOrdenes();
	const { estadoOrden, condicion } = estadoDeOrden(resumen);
	return db
		.select({
			...columnasComunes,
			id: ordenes_fabricacion.id,
			nombre_trabajo: ordenes_fabricacion.nombre_trabajo,
			cantidad: ordenes_fabricacion.cantidad_total,
			terminadas: sql<number>`coalesce(${resumen.terminadas}, 0)`,
			prioridad: ordenes_fabricacion.prioridad,
			fecha_estimada: ordenes_fabricacion.fecha_fin_estimada,
			observaciones: ordenes_fabricacion.observaciones,
			otras_lineas: sql<string | null>`(
				select string_agg(coalesce(p.nombre, l.descripcion_personalizada, 'Personalizado'), ' · ' order by l.orden_linea, l.id)
				from ${lineas_pedido} l
				left join ${productos} p on p.id = l.producto_id
				where l.id in (
					select ${unidades_fabricacion.linea_pedido_id} from ${unidades_fabricacion}
					where ${unidades_fabricacion.orden_fabricacion_id} = ${ordenes_fabricacion.id}
				)
			)`,
			cantidad_lineas: sql<number>`(
				select count(distinct ${unidades_fabricacion.linea_pedido_id})::int from ${unidades_fabricacion}
				where ${unidades_fabricacion.orden_fabricacion_id} = ${ordenes_fabricacion.id}
			)`,
			estado: { nombre: estadoOrden.nombre, color: estadoOrden.color, slug: estadoOrden.slug },
			motivo_pausa: sql<string | null>`(
				select string_agg(distinct trim(${unidades_fabricacion.comentario_estado}), ' · ')
				from ${unidades_fabricacion}
				join ${estados} on ${estados.id} = ${unidades_fabricacion.estado_id}
				where ${unidades_fabricacion.orden_fabricacion_id} = ${ordenes_fabricacion.id}
					and ${estados.slug} = 'pausado'
					and nullif(trim(${unidades_fabricacion.comentario_estado}), '') is not null
			)`,
			responsable: sql<
				string | null
			>`nullif(concat_ws(' ', split_part(${empleados.nombre}, ' ', 1), left(${empleados.apellido}, 1) || '.'), '')`
		})
		.from(ordenes_fabricacion)
		.leftJoin(resumen, eq(resumen.orden_id, ordenes_fabricacion.id))
		.leftJoin(estadoOrden, condicion)
		.leftJoin(lineas_pedido, eq(lineas_pedido.id, ordenes_fabricacion.linea_pedido_id))
		.leftJoin(pedidos, eq(pedidos.id, lineas_pedido.pedido_id))
		.leftJoin(contactos, eq(contactos.id, pedidos.contacto_id))
		.leftJoin(
			productos,
			eq(
				productos.id,
				sql`coalesce(${lineas_pedido.producto_id}, ${ordenes_fabricacion.producto_id})`
			)
		)
		.leftJoin(marcas, eq(marcas.id, productos.marca_id))
		.leftJoin(modelos, eq(modelos.id, productos.modelo_id))
		.leftJoin(tipos_vehiculo, eq(tipos_vehiculo.id, productos.tipo_vehiculo_id))
		.leftJoin(
			categorias_competencia,
			eq(categorias_competencia.id, productos.categoria_competencia_id)
		)
		.leftJoin(empleados, eq(empleados.id, ordenes_fabricacion.asignado_a))
		.where(eq(estadoOrden.es_final, false))
		.orderBy(...ordenDeTrabajo(estadoOrden));
}

async function lineasSinOrden() {
	return db
		.select({
			...columnasComunes,
			linea_id: lineas_pedido.id,
			cantidad: lineas_pedido.cantidad
		})
		.from(lineas_pedido)
		.innerJoin(pedidos, eq(pedidos.id, lineas_pedido.pedido_id))
		.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
		.leftJoin(contactos, eq(contactos.id, pedidos.contacto_id))
		.leftJoin(productos, eq(productos.id, lineas_pedido.producto_id))
		.leftJoin(marcas, eq(marcas.id, productos.marca_id))
		.leftJoin(modelos, eq(modelos.id, productos.modelo_id))
		.leftJoin(tipos_vehiculo, eq(tipos_vehiculo.id, productos.tipo_vehiculo_id))
		.leftJoin(
			categorias_competencia,
			eq(categorias_competencia.id, productos.categoria_competencia_id)
		)
		.where(
			and(
				not(lineaTieneOrden(lineas_pedido.id)),
				not(lineas_pedido.es_flete_recepcion),
				eq(pedidos.historico, false),
				inArray(estadoPedido.slug, PEDIDOS_SIN_EMPEZAR)
			)
		)
		.orderBy(
			sql`${pedidos.fecha_entrega_prometida} asc nulls last`,
			asc(pedidos.id),
			asc(lineas_pedido.orden_linea),
			asc(lineas_pedido.id)
		);
}

export const getTrabajosPendientes = query(async () => {
	await requirePermission('fabricacion', 'view');
	const [ordenes, lineas] = await Promise.all([ordenesSinTerminar(), lineasSinOrden()]);

	return [
		...ordenes.map((fila) => ({
			...datosPedido(fila),
			clave: `orden-${fila.id}`,
			orden: fila.id as number | null,
			que:
				fila.cantidad_lineas > 1
					? fila.nombre_trabajo
					: (fila.producto ?? fila.personalizada ?? fila.nombre_trabajo),
			detalle: fila.cantidad_lineas > 1 ? (fila.otras_lineas ?? '') : detalleProducto(fila),
			cantidad: fila.cantidad,
			terminadas: fila.terminadas,
			prioridad: fila.prioridad ?? 0,
			estado: fila.estado?.nombre ? { nombre: fila.estado.nombre, color: fila.estado.color } : null,
			pausa: fila.estado?.slug === 'pausado' ? fila.motivo_pausa : null,
			observaciones: fila.observaciones?.trim() || null,
			responsable: fila.responsable,
			entrega: fila.fecha_estimada ?? fila.entrega_prometida
		})),
		...lineas.map((fila) => ({
			...datosPedido(fila),
			clave: `linea-${fila.linea_id}`,
			orden: null,
			que: fila.producto ?? fila.personalizada ?? 'Producto sin especificar',
			detalle: detalleProducto(fila),
			cantidad: fila.cantidad,
			terminadas: 0,
			prioridad: 0,
			estado: null,
			pausa: null,
			observaciones: null,
			responsable: null,
			entrega: fila.entrega_prometida
		}))
	];
});

function datosPedido(fila: Comunes) {
	return {
		pedido: fila.pedido_numero,
		cliente: fila.pedido_id ? fila.cliente : 'Stock',
		tipo_trabajo: fila.tipo_trabajo
	};
}
