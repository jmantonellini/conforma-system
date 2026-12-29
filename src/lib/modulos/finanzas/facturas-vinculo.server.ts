import { error } from '@sveltejs/kit';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	estados,
	facturas,
	pedidos,
	recibo_imputaciones,
	recibos
} from '#lib/server/db/schema/index.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { pedidoCobrable } from './cobranzas.server';
import { claseFactura, formatearFactura } from './tipos';

async function bloquearComprobantes(tx: Tx, facturaId: number) {
	const filas = await tx
		.select()
		.from(facturas)
		.where(or(eq(facturas.id, facturaId), eq(facturas.factura_asociada_id, facturaId)))
		.orderBy(facturas.id)
		.for('update');
	const factura = filas.find((f) => f.id === facturaId);
	if (!factura) error(404, 'Factura no encontrada');
	if (factura.estado !== 'autorizada' || claseFactura(factura.tipo) !== 'factura') {
		error(400, 'Solo se vinculan facturas autorizadas');
	}
	return {
		factura,
		ids: filas.map((f) => f.id),
		cobradoPrevio: filas.some((f) => f.cobrado_previo > 0),
		codigo: formatearFactura(factura.tipo, factura.punto_venta, factura.numero)
	};
}

export async function pedidosVinculables(facturaId: number) {
	const [factura] = await db
		.select({ contacto_id: facturas.contacto_id })
		.from(facturas)
		.where(eq(facturas.id, facturaId));
	if (!factura) error(404, 'Factura no encontrada');
	return db
		.select({
			id: pedidos.id,
			numero: pedidos.numero_pedido,
			fecha: pedidos.fecha_pedido,
			total: pedidos.precio_total,
			moneda: pedidos.moneda
		})
		.from(pedidos)
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(and(eq(pedidos.contacto_id, factura.contacto_id), pedidoCobrable))
		.orderBy(desc(pedidos.fecha_pedido), desc(pedidos.id));
}

export async function vincularPedido(facturaId: number, pedidoId: number, usuarioId: number) {
	await db.transaction(async (tx) => {
		const { factura, ids, cobradoPrevio, codigo } = await bloquearComprobantes(tx, facturaId);
		if (factura.pedido_id) error(409, 'La factura ya está vinculada a un pedido');
		const [cobro] = await tx
			.select({ id: recibo_imputaciones.id })
			.from(recibo_imputaciones)
			.innerJoin(recibos, eq(recibos.id, recibo_imputaciones.recibo_id))
			.where(and(inArray(recibo_imputaciones.factura_id, ids), eq(recibos.anulado, false)))
			.limit(1);
		if (cobro || cobradoPrevio) {
			error(409, 'La factura ya tiene cobros imputados y no se puede pasar a un pedido');
		}
		const [pedido] = await tx
			.select({ id: pedidos.id })
			.from(pedidos)
			.innerJoin(estados, eq(estados.id, pedidos.estado_id))
			.where(
				and(eq(pedidos.id, pedidoId), eq(pedidos.contacto_id, factura.contacto_id), pedidoCobrable)
			)
			.for('update', { of: pedidos });
		if (!pedido) error(404, 'El pedido no es de este cliente o no admite cobros');
		await tx.update(facturas).set({ pedido_id: pedidoId }).where(inArray(facturas.id, ids));
		await registrarAuditoria(tx, {
			entidad: 'pedido',
			entidadId: pedidoId,
			usuarioId,
			accion: 'factura_vinculada',
			detalle: codigo
		});
	});
}

export async function desvincularPedido(facturaId: number, usuarioId: number) {
	return db.transaction(async (tx) => {
		const { factura, ids, codigo } = await bloquearComprobantes(tx, facturaId);
		if (!factura.pedido_id) error(409, 'La factura no está vinculada a un pedido');
		await tx.update(facturas).set({ pedido_id: null }).where(inArray(facturas.id, ids));
		await registrarAuditoria(tx, {
			entidad: 'pedido',
			entidadId: factura.pedido_id,
			usuarioId,
			accion: 'factura_desvinculada',
			detalle: codigo
		});
		return factura.pedido_id;
	});
}
