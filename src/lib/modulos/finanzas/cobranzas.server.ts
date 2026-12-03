import { error } from '@sveltejs/kit';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db, type Tx } from '$lib/server/db';
import { contactos, estados, pagos, pedidos } from '$lib/server/db/schema';
import { redondearPrecio } from '$lib/utils/precios';
import { PEDIDO_SLUG } from '$lib/modulos/pedidos/tipos';
import { ref } from './sql.server';

export const pagadoDelPedido = sql<number>`coalesce(${ref(pedidos.anticipo)}, 0) + coalesce((
	select sum(${pagos.monto_aplicado}) from ${pagos} where ${pagos.pedido_id} = ${ref(pedidos.id)}
), 0)`.mapWith(Number);

export const saldoDelPedido =
	sql<number>`${ref(pedidos.precio_total)} - (${pagadoDelPedido})`.mapWith(Number);

export const pedidoCobrable = and(
	eq(pedidos.historico, false),
	ne(estados.slug, PEDIDO_SLUG.CANCELADO)
);

export function pedidosConSaldo(contactoId: number) {
	return db
		.select({
			id: pedidos.id,
			numero: pedidos.numero_pedido,
			fecha: pedidos.fecha_pedido,
			moneda: pedidos.moneda,
			tipo_cambio: pedidos.tipo_cambio,
			total: pedidos.precio_total,
			pagado: pagadoDelPedido,
			saldo: saldoDelPedido,
			estado: { nombre: estados.nombre, color: estados.color }
		})
		.from(pedidos)
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(and(eq(pedidos.contacto_id, contactoId), pedidoCobrable, sql`${saldoDelPedido} > 0.009`))
		.orderBy(pedidos.fecha_pedido, pedidos.id);
}

export async function bloquearPedidos(tx: Tx, contactoId: number, ids: number[]) {
	if (!ids.length) return new Map<number, PedidoBloqueado>();
	const filas = await tx
		.select({
			id: pedidos.id,
			numero: pedidos.numero_pedido,
			contacto_id: pedidos.contacto_id,
			moneda: pedidos.moneda,
			total: pedidos.precio_total,
			anticipo: pedidos.anticipo,
			historico: pedidos.historico,
			estado: estados.slug
		})
		.from(pedidos)
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(inArray(pedidos.id, ids))
		.for('update', { of: pedidos });
	const pagado = await tx
		.select({
			pedido_id: pagos.pedido_id,
			total: sql<number>`coalesce(sum(${pagos.monto_aplicado}), 0)`.mapWith(Number)
		})
		.from(pagos)
		.where(inArray(pagos.pedido_id, ids))
		.groupBy(pagos.pedido_id);
	const pagadoPor = new Map(pagado.map((fila) => [fila.pedido_id, fila.total]));
	const resultado = new Map<number, PedidoBloqueado>();
	for (const fila of filas) {
		if (fila.contacto_id !== contactoId) error(400, `${fila.numero} es de otro cliente`);
		if (fila.estado === PEDIDO_SLUG.CANCELADO) error(400, `${fila.numero} está cancelado`);
		const saldo = redondearPrecio(
			(fila.total ?? 0) - (fila.anticipo ?? 0) - (pagadoPor.get(fila.id) ?? 0)
		);
		resultado.set(fila.id, { ...fila, saldo });
	}
	for (const id of ids) if (!resultado.has(id)) error(404, 'Pedido no encontrado');
	return resultado;
}

export type PedidoBloqueado = {
	id: number;
	numero: string;
	moneda: 'USD' | 'ARS';
	saldo: number;
};

export async function clienteExiste(tx: Tx, contactoId: number) {
	const [cliente] = await tx
		.select({ id: contactos.id, razon_social: contactos.razon_social })
		.from(contactos)
		.where(eq(contactos.id, contactoId));
	if (!cliente) error(404, 'Cliente no encontrado');
	return cliente;
}
