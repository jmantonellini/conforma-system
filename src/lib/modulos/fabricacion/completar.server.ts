import { and, eq, isNotNull, lt, ne, not, notExists, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import {
	estados,
	lineas_pedido,
	ordenes_fabricacion,
	reservas_stock,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { enviadoDeLinea } from '#lib/modulos/pedidos/envios.server.ts';
import { moverPedidoAutomatico } from '#lib/modulos/pedidos/pedidos.server.ts';
import { PEDIDO_SLUG } from '#lib/modulos/pedidos/tipos.ts';
import { lineaTieneOrden } from './fabricacion.server';

export async function completarPedidoSiTermino(tx: Tx, ordenId: number, usuarioId: number) {
	const [orden] = await tx
		.select({ pedido_id: lineas_pedido.pedido_id })
		.from(ordenes_fabricacion)
		.innerJoin(lineas_pedido, eq(lineas_pedido.id, ordenes_fabricacion.linea_pedido_id))
		.where(eq(ordenes_fabricacion.id, ordenId));
	if (orden) await completarPedidoSiCorresponde(tx, orden.pedido_id, usuarioId);
}

export async function completarPedidoSiCorresponde(tx: Tx, pedidoId: number, usuarioId: number) {
	const [unidades] = await tx
		.select({
			terminadas: sql<number>`(count(*) filter (where ${estados.es_final}))::int`,
			pendientes: sql<number>`(count(*) filter (where not ${estados.es_final}))::int`
		})
		.from(unidades_fabricacion)
		.innerJoin(estados, eq(estados.id, unidades_fabricacion.estado_id))
		.innerJoin(
			ordenes_fabricacion,
			eq(ordenes_fabricacion.id, unidades_fabricacion.orden_fabricacion_id)
		)
		.innerJoin(lineas_pedido, eq(lineas_pedido.id, ordenes_fabricacion.linea_pedido_id))
		.where(eq(lineas_pedido.pedido_id, pedidoId));
	if (!unidades.terminadas || unidades.pendientes) return;

	const [sinFabricar] = await tx
		.select({ id: lineas_pedido.id })
		.from(lineas_pedido)
		.where(
			and(
				eq(lineas_pedido.pedido_id, pedidoId),
				isNotNull(lineas_pedido.producto_id),
				eq(lineas_pedido.es_flete_recepcion, false),
				not(lineaTieneOrden(lineas_pedido.id)),
				lt(enviadoDeLinea, lineas_pedido.cantidad),
				notExists(
					tx
						.select({ id: reservas_stock.id })
						.from(reservas_stock)
						.where(
							and(
								eq(reservas_stock.linea_pedido_id, lineas_pedido.id),
								ne(reservas_stock.estado, 'liberada')
							)
						)
				)
			)
		)
		.limit(1);
	if (sinFabricar) return;

	await moverPedidoAutomatico(tx, pedidoId, {
		desde: [
			PEDIDO_SLUG.PENDIENTE,
			PEDIDO_SLUG.PREPARANDO_MATERIAL,
			PEDIDO_SLUG.EN_PRODUCCION,
			PEDIDO_SLUG.DEMORADO
		],
		hacia: PEDIDO_SLUG.COMPLETADO,
		usuarioId,
		comentario: 'Fabricación finalizada'
	});
}
