import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import { contactos, estados, facturas, pagos, pedidos } from '#lib/server/db/schema/index.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { PEDIDO_SLUG } from '#lib/modulos/pedidos/tipos.ts';
import { ref } from './sql.server';
import { formatearFactura } from './tipos';

export const pagadoDelPedido = sql<number>`coalesce(${ref(pedidos.anticipo)}, 0) + coalesce((
	select sum(${pagos.monto_aplicado}) from ${pagos} where ${pagos.pedido_id} = ${ref(pedidos.id)}
), 0)`.mapWith(Number);

export const saldoDelPedido =
	sql<number>`${ref(pedidos.precio_total)} - (${pagadoDelPedido})`.mapWith(Number);

export const pedidoCobrable = and(
	eq(pedidos.historico, false),
	ne(estados.slug, PEDIDO_SLUG.CANCELADO)
);

export const esCreditoVenta = sql<boolean>`${ref(facturas.tipo)} like 'NC%'`;

const imputadoFactura = sql<number>`coalesce((
	select sum(ri.importe) from recibo_imputaciones ri
	join recibos r on r.id = ri.recibo_id
	where ri.factura_id = ${ref(facturas.id)} and not r.anulado
), 0)`;

const notasAplicadas = sql<number>`coalesce((
	select sum(nc.total) from facturas nc
	where nc.factura_asociada_id = ${ref(facturas.id)} and nc.estado = 'autorizada' and nc.tipo like 'NC%'
), 0)`;

const asociadaCobrable = sql<boolean>`exists (
	select 1 from facturas a where a.id = ${ref(facturas.factura_asociada_id)} and a.pedido_id is null
)`;

export const saldoFactura = sql<number>`(case when ${esCreditoVenta}
	then ${ref(facturas.total)} - ${ref(facturas.cobrado_previo)} - ${imputadoFactura} - (case when ${asociadaCobrable} then ${ref(facturas.total)} else 0 end)
	else ${ref(facturas.total)} - ${ref(facturas.cobrado_previo)} - ${imputadoFactura} - ${notasAplicadas}
end)`.mapWith(Number);

export const facturaCobrable = and(isNull(facturas.pedido_id), eq(facturas.estado, 'autorizada'));

export const imputadoFacturasRecibo = (reciboId: SQL) => sql<number>`coalesce((
	select sum(case when f.tipo like 'NC%' then -ri.importe else ri.importe end)
	from recibo_imputaciones ri join facturas f on f.id = ri.factura_id
	where ri.recibo_id = ${reciboId}
), 0)`;

export function facturasConSaldo(contactoId: number) {
	return db
		.select({
			id: facturas.id,
			tipo: facturas.tipo,
			punto_venta: facturas.punto_venta,
			numero: facturas.numero,
			fecha: facturas.fecha,
			vencimiento: facturas.fecha_vencimiento_pago,
			total: facturas.total,
			saldo: saldoFactura,
			credito: esCreditoVenta
		})
		.from(facturas)
		.where(and(eq(facturas.contacto_id, contactoId), facturaCobrable, sql`${saldoFactura} > 0.009`))
		.orderBy(asc(facturas.fecha), asc(facturas.id));
}

export const ENTREGAS = ['entregado', 'sin_entregar'] as const;
export const ANTIGUEDADES = ['30', '60', '90', '180', '365'] as const;

const DIA = 86_400_000;

export type FiltrosPendientes = {
	entrega?: (typeof ENTREGAS)[number];
	antiguedad?: (typeof ANTIGUEDADES)[number];
};

export async function pendientesDeClientes({ entrega, antiguedad }: FiltrosPendientes = {}) {
	const [filasPedidos, filasFacturas] = await Promise.all([
		db
			.select({
				id: pedidos.id,
				contacto_id: pedidos.contacto_id,
				codigo: pedidos.numero_pedido,
				fecha: pedidos.fecha_pedido,
				moneda: pedidos.moneda,
				total: pedidos.precio_total,
				saldo: saldoDelPedido,
				estado: estados.nombre,
				slug: estados.slug,
				fecha_prometida: pedidos.fecha_entrega_prometida,
				fecha_entrega: pedidos.fecha_entrega_real
			})
			.from(pedidos)
			.innerJoin(estados, eq(estados.id, pedidos.estado_id))
			.where(and(pedidoCobrable, sql`${saldoDelPedido} > 0.009`)),
		db
			.select({
				id: facturas.id,
				contacto_id: facturas.contacto_id,
				tipo: facturas.tipo,
				punto_venta: facturas.punto_venta,
				numero: facturas.numero,
				fecha: facturas.fecha,
				vencimiento: facturas.fecha_vencimiento_pago,
				total: facturas.total,
				saldo: saldoFactura,
				credito: esCreditoVenta
			})
			.from(facturas)
			.where(and(facturaCobrable, sql`${saldoFactura} > 0.009`))
	]);
	const desde = antiguedad ? Date.now() - Number(antiguedad) * DIA : null;
	const filtrado = !!entrega || !!antiguedad;
	return [
		...filasPedidos.map((p) => ({
			clase: 'pedido' as const,
			id: p.id,
			contacto_id: p.contacto_id,
			codigo: p.codigo,
			fecha: p.fecha,
			moneda: p.moneda,
			total: p.total ?? 0,
			saldo: p.saldo,
			credito: false,
			entregado: p.slug === PEDIDO_SLUG.ENTREGADO,
			estado: p.estado,
			vencimiento: null as Date | null,
			fecha_prometida: p.fecha_prometida,
			fecha_entrega: p.fecha_entrega
		})),
		...filasFacturas.map((f) => ({
			clase: 'factura' as const,
			id: f.id,
			contacto_id: f.contacto_id,
			codigo: formatearFactura(f.tipo, f.punto_venta, f.numero),
			fecha: f.fecha,
			moneda: 'ARS' as const,
			total: f.total,
			saldo: f.saldo,
			credito: f.credito,
			entregado: true,
			estado: f.credito ? 'Nota de crédito' : 'Facturado',
			vencimiento: f.vencimiento,
			fecha_prometida: null as Date | null,
			fecha_entrega: null as Date | null
		}))
	].filter(
		(p) =>
			(!filtrado || !p.credito) &&
			(!entrega || p.entregado === (entrega === 'entregado')) &&
			(desde === null || p.fecha.getTime() <= desde)
	);
}

export type FacturaBloqueada = {
	id: number;
	tipo: string;
	punto_venta: number;
	numero: number | null;
	credito: boolean;
	saldo: number;
};

export async function bloquearFacturas(tx: Tx, contactoId: number, ids: number[]) {
	if (!ids.length) return new Map<number, FacturaBloqueada>();
	const filas = await tx
		.select({
			id: facturas.id,
			tipo: facturas.tipo,
			punto_venta: facturas.punto_venta,
			numero: facturas.numero,
			contacto_id: facturas.contacto_id,
			pedido_id: facturas.pedido_id,
			estado: facturas.estado
		})
		.from(facturas)
		.where(inArray(facturas.id, ids))
		.for('update');
	const saldos = await tx
		.select({ id: facturas.id, saldo: saldoFactura, credito: esCreditoVenta })
		.from(facturas)
		.where(inArray(facturas.id, ids));
	const resultado = new Map<number, FacturaBloqueada>();
	for (const fila of filas) {
		if (fila.contacto_id !== contactoId) error(400, 'Hay una factura de otro cliente');
		if (fila.pedido_id) error(400, 'Esa factura se cobra desde su pedido');
		if (fila.estado !== 'autorizada') error(400, 'Solo se cobran facturas autorizadas');
		const saldo = saldos.find((s) => s.id === fila.id)!;
		resultado.set(fila.id, {
			...fila,
			credito: saldo.credito,
			saldo: redondearPrecio(saldo.saldo)
		});
	}
	for (const id of ids) if (!resultado.has(id)) error(404, 'Factura no encontrada');
	return resultado;
}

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
		if (fila.historico) error(400, `${fila.numero} es histórico y no admite cobros`);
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
