import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	contactos,
	cotizaciones,
	facturas,
	lineas_pedido,
	ordenes_fabricacion,
	pagos,
	pedidos,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';

export async function cambiarClientePedido(
	pedidoId: number,
	contactoId: number,
	usuarioId: number
) {
	await db.transaction(async (tx) => {
		const [pedido] = await tx
			.select({ contacto_id: pedidos.contacto_id, historico: pedidos.historico })
			.from(pedidos)
			.where(eq(pedidos.id, pedidoId))
			.for('update');
		if (!pedido) error(404, 'Pedido no encontrado');
		if (pedido.historico) error(400, 'Un pedido histórico no se puede cambiar de cliente');
		if (pedido.contacto_id === contactoId) return;

		const nombres = await tx
			.select({ id: contactos.id, razon_social: contactos.razon_social })
			.from(contactos)
			.where(
				inArray(
					contactos.id,
					[pedido.contacto_id, contactoId].filter((id) => id != null)
				)
			);
		const nombre = (id: number | null) =>
			nombres.find((c) => c.id === id)?.razon_social ?? 'sin cliente';
		if (!nombres.some((c) => c.id === contactoId)) error(404, 'Cliente no encontrado');

		const [recibo] = await tx
			.select({ id: pagos.id })
			.from(pagos)
			.where(and(eq(pagos.pedido_id, pedidoId), isNotNull(pagos.recibo_id)))
			.limit(1);
		if (recibo) {
			error(409, 'El pedido tiene recibos a nombre del cliente actual: anulalos primero');
		}
		const [factura] = await tx
			.select({ id: facturas.id })
			.from(facturas)
			.where(eq(facturas.pedido_id, pedidoId))
			.limit(1);
		if (factura) error(409, 'El pedido tiene facturas a nombre del cliente actual');

		await tx
			.update(pedidos)
			.set({ contacto_id: contactoId, updated_at: new Date() })
			.where(eq(pedidos.id, pedidoId));
		await tx
			.update(cotizaciones)
			.set({ contacto_id: contactoId })
			.where(eq(cotizaciones.pedido_id, pedidoId));
		if (pedido.contacto_id != null) {
			const lineas = tx
				.select({ id: lineas_pedido.id })
				.from(lineas_pedido)
				.where(eq(lineas_pedido.pedido_id, pedidoId));
			const ordenes = tx
				.select({ id: ordenes_fabricacion.id })
				.from(ordenes_fabricacion)
				.where(inArray(ordenes_fabricacion.linea_pedido_id, lineas));
			await tx
				.update(unidades_fabricacion)
				.set({ contacto_id: contactoId })
				.where(
					and(
						eq(unidades_fabricacion.contacto_id, pedido.contacto_id),
						or(
							inArray(unidades_fabricacion.linea_pedido_id, lineas),
							inArray(unidades_fabricacion.orden_fabricacion_id, ordenes)
						)
					)
				);
		}
		await registrarAuditoria(tx, {
			entidad: 'pedido',
			entidadId: pedidoId,
			usuarioId,
			accion: 'edicion',
			detalle: `Cliente: ${nombre(pedido.contacto_id)} → ${nombre(contactoId)}`
		});
	});
}
