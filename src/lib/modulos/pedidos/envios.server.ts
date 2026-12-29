import { and, asc, count, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	contactos,
	envio_lineas,
	envios,
	estados,
	lineas_pedido,
	ordenes_fabricacion,
	pedidos,
	productos,
	transportistas,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';

export async function bloquearPedidoTx(tx: Tx, pedidoId: number) {
	const [pedido] = await tx
		.select({ id: pedidos.id })
		.from(pedidos)
		.where(eq(pedidos.id, pedidoId))
		.for('update');
	if (!pedido) error(404, 'Pedido no encontrado');
}

export type ContenidoEnvio = { linea_pedido_id: number; descripcion: string; cantidad: number };

export const enviadoDeLinea = sql<number>`(select coalesce(sum(${envio_lineas.cantidad}), 0)::int from ${envio_lineas} where ${envio_lineas.linea_pedido_id} = ${lineas_pedido.id})`;

const estadosDeUnidades = sql`
	select ${unidades_fabricacion.estado_id} from ${unidades_fabricacion}
	where ${unidades_fabricacion.linea_pedido_id} = ${lineas_pedido.id}
	union all
	select ${unidades_fabricacion.estado_id} from ${unidades_fabricacion}
	join ${ordenes_fabricacion} on ${ordenes_fabricacion.id} = ${unidades_fabricacion.orden_fabricacion_id}
	where ${ordenes_fabricacion.linea_pedido_id} = ${lineas_pedido.id}
		and ${unidades_fabricacion.linea_pedido_id} is null
`;

export const listoDeLinea = (
	pedidoCompletado: SQL
) => sql<number>`least(${lineas_pedido.cantidad}, coalesce(
	(
		select case when count(*) > 0 then (count(*) filter (where estado_unidad.es_final))::int end
		from (${estadosDeUnidades}) as unidad
		left join ${estados} as estado_unidad on estado_unidad.id = unidad.estado_id
	),
	case when ${pedidoCompletado} then ${lineas_pedido.cantidad} else 0 end
))`;

const descripcionLinea = sql<string>`coalesce(${productos.nombre}, ${lineas_pedido.descripcion_personalizada}, 'Producto')`;

export const describirContenido = (contenido: ContenidoEnvio[]) =>
	contenido.map((item) => `${item.cantidad} × ${item.descripcion}`).join(', ');

export async function contenidoDeEnvios(envioIds: number[], ejecutor: Tx | typeof db = db) {
	const contenido = new Map<number, ContenidoEnvio[]>();
	if (!envioIds.length) return contenido;
	const filas = await ejecutor
		.select({
			envio_id: envio_lineas.envio_id,
			linea_pedido_id: envio_lineas.linea_pedido_id,
			descripcion: descripcionLinea,
			cantidad: envio_lineas.cantidad
		})
		.from(envio_lineas)
		.innerJoin(lineas_pedido, eq(lineas_pedido.id, envio_lineas.linea_pedido_id))
		.leftJoin(productos, eq(productos.id, lineas_pedido.producto_id))
		.where(inArray(envio_lineas.envio_id, envioIds))
		.orderBy(asc(lineas_pedido.orden_linea), asc(lineas_pedido.id));
	for (const { envio_id, ...item } of filas) {
		contenido.set(envio_id, [...(contenido.get(envio_id) ?? []), item]);
	}
	return contenido;
}

async function lineasParaEnviar(ejecutor: Tx | typeof db, pedidoId: number) {
	return ejecutor
		.select({
			id: lineas_pedido.id,
			descripcion: descripcionLinea,
			cantidad: lineas_pedido.cantidad,
			enviado: enviadoDeLinea
		})
		.from(lineas_pedido)
		.leftJoin(productos, eq(productos.id, lineas_pedido.producto_id))
		.where(and(eq(lineas_pedido.pedido_id, pedidoId), eq(lineas_pedido.es_flete_recepcion, false)))
		.orderBy(asc(lineas_pedido.orden_linea), asc(lineas_pedido.id))
		.then((filas) =>
			filas
				.filter((fila) => fila.cantidad > 0)
				.map((fila) => ({
					...fila,
					pendiente: Math.max(fila.cantidad - fila.enviado, 0)
				}))
		);
}

export async function validarContenidoEnvio(
	tx: Tx,
	pedidoId: number,
	pedidas: { linea_pedido_id: number; cantidad: number }[]
) {
	const lineas = await lineasParaEnviar(tx, pedidoId);
	const porId = new Map(lineas.map((linea) => [linea.id, linea]));
	const sumadas = new Map<number, number>();
	for (const item of pedidas) {
		if (item.cantidad > 0) {
			sumadas.set(item.linea_pedido_id, (sumadas.get(item.linea_pedido_id) ?? 0) + item.cantidad);
		}
	}
	const contenido = [...sumadas].map(([linea_pedido_id, cantidad]) => ({
		linea_pedido_id,
		cantidad
	}));
	if (lineas.length && !contenido.length) error(400, 'Indicá qué productos van en este envío');
	for (const item of contenido) {
		const linea = porId.get(item.linea_pedido_id);
		if (!linea) error(400, 'Hay un producto que no es de este pedido');
		if (item.cantidad > linea.pendiente) {
			error(
				400,
				`De ${linea.descripcion} quedan ${linea.pendiente} por enviar y se indicaron ${item.cantidad}`
			);
		}
	}
	const completo = lineas.every((linea) => linea.pendiente === (sumadas.get(linea.id) ?? 0));
	return {
		contenido: contenido.map((item) => ({
			...item,
			descripcion: porId.get(item.linea_pedido_id)!.descripcion
		})),
		completo
	};
}

export async function listarEnvios(
	ejecutor: Tx | typeof db,
	{
		estado,
		page,
		limit
	}: { estado?: 'entregado' | 'preparado' | 'despachado'; page: number; limit: number }
) {
	const offset = (page - 1) * limit;
	const where = estado ? eq(envios.estado, estado) : undefined;

	const data = await ejecutor
		.select({
			id: envios.id,
			pedido_id: envios.pedido_id,
			numero_guia: envios.numero_guia,
			estado: envios.estado,
			fecha_envio: envios.fecha_envio,
			fecha_entrega: envios.fecha_entrega,
			cantidad_bultos: envios.cantidad_bultos,
			transportista: transportistas.nombre,
			pedido_numero: pedidos.numero_pedido,
			cliente_nombre: contactos.razon_social
		})
		.from(envios)
		.innerJoin(transportistas, eq(envios.transportista_id, transportistas.id))
		.innerJoin(pedidos, eq(envios.pedido_id, pedidos.id))
		.leftJoin(contactos, eq(pedidos.contacto_id, contactos.id))
		.where(where)
		.orderBy(desc(envios.created_at))
		.limit(limit)
		.offset(offset);

	const [total] = await ejecutor.select({ count: count() }).from(envios).where(where);

	return { data, total: total?.count ?? 0, page, limit };
}

export async function enviosDePedido(ejecutor: Tx | typeof db, pedidoId: number) {
	const filas = await ejecutor
		.select({
			id: envios.id,
			numero_guia: envios.numero_guia,
			estado: envios.estado,
			fecha_envio: envios.fecha_envio,
			fecha_entrega: envios.fecha_entrega,
			cantidad_bultos: envios.cantidad_bultos,
			observaciones: envios.observaciones,
			transportista: transportistas.nombre
		})
		.from(envios)
		.innerJoin(transportistas, eq(envios.transportista_id, transportistas.id))
		.where(eq(envios.pedido_id, pedidoId))
		.orderBy(desc(envios.created_at));
	const contenido = await contenidoDeEnvios(
		filas.map((fila) => fila.id),
		ejecutor
	);
	return filas.map((fila) => ({ ...fila, contenido: contenido.get(fila.id) ?? [] }));
}

export async function entregarEnvio(ejecutor: Tx | typeof db, envioId: number) {
	const [envio] = await ejecutor
		.select({ pedido_id: envios.pedido_id })
		.from(envios)
		.where(eq(envios.id, envioId))
		.limit(1);
	if (!envio) error(404, 'Envío no encontrado');

	const actualizados = await ejecutor
		.update(envios)
		.set({ estado: 'entregado', fecha_entrega: new Date() })
		.where(and(eq(envios.id, envioId), ne(envios.estado, 'entregado')))
		.returning({ id: envios.id });

	return { pedidoId: envio.pedido_id, entregado: actualizados.length > 0 };
}
