import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import {
	estados,
	lineas_pedido,
	movimientos_stock,
	ordenes_fabricacion,
	pedidos,
	unidades_fabricacion,
	movimientos_insumos,
	lotes_consumo
} from '#lib/server/db/schema/index.ts';
import { estadoPorSlug, registrarCambioEstado, validarTransicion } from '#lib/server/estados.ts';
import {
	notificar,
	participantesOrden
} from '#lib/modulos/notificaciones/notificaciones.server.ts';
import { moverPedidoAutomatico } from '#lib/modulos/pedidos/pedidos.server.ts';
import { PEDIDO_SLUG } from '#lib/modulos/pedidos/tipos.ts';
import { registrarIngresoProduccionTx } from '#lib/modulos/stock/stock.server.ts';
import { completarPedidoSiTermino } from './completar.server';
import { ESTADO_FABRICACION, etiquetaUnidad } from './tipos';

async function iniciarProduccionPedido(tx: Tx, ordenId: number, usuarioId: number) {
	const [orden] = await tx
		.select({ pedido_id: lineas_pedido.pedido_id })
		.from(ordenes_fabricacion)
		.innerJoin(lineas_pedido, eq(lineas_pedido.id, ordenes_fabricacion.linea_pedido_id))
		.where(eq(ordenes_fabricacion.id, ordenId));
	if (!orden) return;
	await moverPedidoAutomatico(tx, orden.pedido_id, {
		desde: [PEDIDO_SLUG.PENDIENTE, PEDIDO_SLUG.PREPARANDO_MATERIAL],
		hacia: PEDIDO_SLUG.EN_PRODUCCION,
		usuarioId,
		comentario: `OF-${ordenId} en producción`
	});
}

async function reabrirPedidoDeOrden(tx: Tx, ordenId: number, usuarioId: number, motivo: string) {
	const [pedido] = await tx
		.select({ id: pedidos.id, slug: estados.slug, numero: pedidos.numero_pedido })
		.from(ordenes_fabricacion)
		.innerJoin(lineas_pedido, eq(lineas_pedido.id, ordenes_fabricacion.linea_pedido_id))
		.innerJoin(pedidos, eq(pedidos.id, lineas_pedido.pedido_id))
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(eq(ordenes_fabricacion.id, ordenId));
	if (!pedido) return;
	if (pedido.slug === PEDIDO_SLUG.ENTREGADO || pedido.slug === PEDIDO_SLUG.CANCELADO) {
		error(409, `El pedido ${pedido.numero} ya está cerrado: no se puede reabrir la unidad`);
	}
	await moverPedidoAutomatico(tx, pedido.id, {
		desde: [PEDIDO_SLUG.COMPLETADO],
		hacia: PEDIDO_SLUG.EN_PRODUCCION,
		usuarioId,
		comentario: `OF-${ordenId} reabierta: ${motivo}`
	});
}

export async function cambiarEstadoUnidadTx(
	tx: Tx,
	{
		unidadId,
		destinoId,
		comentario,
		reapertura = false,
		usuarioId
	}: {
		unidadId: number;
		destinoId: number | null;
		comentario?: string;
		reapertura?: boolean;
		usuarioId: number;
	}
) {
	const [unidad] = await tx
		.select({
			id: unidades_fabricacion.id,
			numero_serie: unidades_fabricacion.numero_serie,
			numero: unidades_fabricacion.numero,
			estado_id: unidades_fabricacion.estado_id,
			es_defectuoso: unidades_fabricacion.es_defectuoso,
			orden_id: ordenes_fabricacion.id,
			es_para_stock: ordenes_fabricacion.es_para_stock,
			producto_id: ordenes_fabricacion.producto_id,
			ingreso_stock: movimientos_stock.id
		})
		.from(unidades_fabricacion)
		.innerJoin(
			ordenes_fabricacion,
			eq(ordenes_fabricacion.id, unidades_fabricacion.orden_fabricacion_id)
		)
		.leftJoin(
			movimientos_stock,
			eq(movimientos_stock.unidad_fabricacion_id, unidades_fabricacion.id)
		)
		.where(eq(unidades_fabricacion.id, unidadId))
		.for('update', { of: unidades_fabricacion });
	if (!unidad) error(404, `Unidad ${unidadId} no encontrada`);

	let destino;
	if (reapertura) {
		const [origen] = await tx
			.select({ es_final: estados.es_final })
			.from(estados)
			.where(eq(estados.id, unidad.estado_id));
		if (!origen?.es_final) error(409, `La unidad ${etiquetaUnidad(unidad)} no está terminada`);
		destino = await estadoPorSlug('fabricacion', ESTADO_FABRICACION.EN_PRODUCCION, tx);
	} else {
		destino = await validarTransicion(tx, unidad.estado_id, destinoId!);
	}
	if (unidad.ingreso_stock && !destino.es_final) {
		error(409, 'No se puede reabrir una unidad que ya ingresó al stock');
	}
	if (reapertura) {
		await reabrirPedidoDeOrden(tx, unidad.orden_id, usuarioId, comentario ?? '');
	}

	await tx
		.update(unidades_fabricacion)
		.set({ estado_id: destino.id, comentario_estado: comentario?.trim() || null })
		.where(eq(unidades_fabricacion.id, unidadId));
	await registrarCambioEstado(tx, {
		flujo: 'fabricacion',
		entidadId: unidadId,
		usuarioId: usuarioId,
		anteriorId: unidad.estado_id,
		nuevoId: destino.id,
		comentario
	});

	if (
		destino.es_final ||
		destino.slug === ESTADO_FABRICACION.EN_PRODUCCION ||
		destino.slug === ESTADO_FABRICACION.LIMPIEZA
	) {
		await iniciarProduccionPedido(tx, unidad.orden_id, usuarioId);
	}

	if (destino.slug === ESTADO_FABRICACION.PAUSADO) {
		await notificar(
			await participantesOrden(unidad.orden_id, tx),
			{
				modulo: 'fabricacion',
				titulo: `Producción pausada en OF-${unidad.orden_id}`,
				mensaje: `Unidad ${etiquetaUnidad(unidad)}${comentario ? ` · ${comentario}` : ''}`,
				link: `/fabricacion/${unidad.orden_id}`
			},
			{ actor: usuarioId, ejecutor: tx }
		);
	}

	if (destino.es_final) {
		if (unidad.es_para_stock && unidad.producto_id && !unidad.es_defectuoso) {
			await registrarIngresoProduccionTx(tx, {
				productoId: unidad.producto_id,
				unidadId,
				usuarioId: usuarioId
			});
		}
		await completarPedidoSiTermino(tx, unidad.orden_id, usuarioId);
	}
	return unidad.orden_id;
}

export async function exigirOrdenEliminableTx(tx: Tx, id: number) {
	const [terminada] = await tx
		.select({ id: unidades_fabricacion.id })
		.from(unidades_fabricacion)
		.innerJoin(estados, eq(estados.id, unidades_fabricacion.estado_id))
		.where(and(eq(unidades_fabricacion.orden_fabricacion_id, id), eq(estados.es_final, true)))
		.limit(1);
	if (terminada) error(409, 'No se puede eliminar una orden con unidades terminadas');
	const [conMovimientos] = await tx
		.select({ id: movimientos_insumos.id })
		.from(movimientos_insumos)
		.where(eq(movimientos_insumos.orden_fabricacion_id, id))
		.limit(1);
	const [conLotes] = await tx
		.select({ id: lotes_consumo.id })
		.from(lotes_consumo)
		.where(eq(lotes_consumo.orden_fabricacion_id, id))
		.limit(1);
	if (conMovimientos || conLotes) {
		error(409, 'No se puede eliminar una orden que ya consumió insumos');
	}
}
