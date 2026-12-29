import { error, invalid } from '@sveltejs/kit';
import { and, desc, eq, sum } from 'drizzle-orm';
import { secuencial, type Tx } from '#lib/server/db/index.ts';
import { estados, pagos, pedidos } from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { fechaDesdeInput, fechaInput, formatearFecha } from '#lib/utils/fechas.ts';
import type { Moneda } from '#lib/utils/moneda.ts';
import { formatearDosDecimales, formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
import { ajustarAlSaldo, montoAplicado, totalAjustado, type TipoAjuste } from './pagos';
import { ESTADO_PAGO, METODO_PAGO, PEDIDO_SLUG, type EstadoPago } from './tipos';

type MetodoPago = (typeof METODO_PAGO)[keyof typeof METODO_PAGO];

type DatosPago = {
	pedido_id: number;
	pago_id?: number;
	monto: number;
	moneda: Moneda;
	fecha_pago?: string;
	recibo?: string;
	metodo_pago?: MetodoPago;
	cantidad_cuotas?: number;
	observaciones?: string;
	bonificar_diferencia: boolean;
};

export async function pagosDePedido(ejecutor: Ejecutor, pedidoId: number) {
	const [pagosRows, pedidoRow] = await secuencial(
		() =>
			ejecutor
				.select()
				.from(pagos)
				.where(eq(pagos.pedido_id, pedidoId))
				.orderBy(desc(pagos.created_at)),
		() =>
			ejecutor
				.select({
					precio_total: pedidos.precio_total,
					anticipo: pedidos.anticipo,
					moneda: pedidos.moneda,
					tipo_cambio: pedidos.tipo_cambio,
					historico: pedidos.historico
				})
				.from(pedidos)
				.where(eq(pedidos.id, pedidoId))
				.then((r) => r[0])
	);

	const totalPagado = redondearPrecio(
		(pedidoRow?.anticipo || 0) + pagosRows.reduce((s, p) => s + (p.monto_aplicado || 0), 0)
	);
	const saldo = redondearPrecio((pedidoRow?.precio_total || 0) - totalPagado);

	let estado: EstadoPago;
	if (saldo <= 0 && pedidoRow?.precio_total) {
		estado = ESTADO_PAGO.PAGADO;
	} else if (totalPagado === 0) {
		estado = ESTADO_PAGO.SIN_PAGAR;
	} else if (totalPagado === (pedidoRow?.anticipo || 0) && pagosRows.length === 0) {
		estado = ESTADO_PAGO.ANTICIPO;
	} else {
		estado = ESTADO_PAGO.PARCIAL;
	}

	return {
		pagos: pagosRows,
		totalPagado,
		saldo,
		estado,
		total: pedidoRow?.precio_total ?? 0,
		moneda: pedidoRow?.moneda ?? 'USD',
		tipo_cambio_pedido: pedidoRow?.tipo_cambio ?? null,
		historico: pedidoRow?.historico ?? false
	};
}

export async function monedaDelPedido(ejecutor: Ejecutor, pedidoId: number) {
	const [pedido] = await ejecutor
		.select({ moneda: pedidos.moneda })
		.from(pedidos)
		.where(eq(pedidos.id, pedidoId));
	if (!pedido) error(404, 'Pedido no encontrado');
	return pedido.moneda;
}

async function bloquearPedidoConSaldo(tx: Tx, pedidoId: number) {
	const [pedido] = await tx
		.select({
			id: pedidos.id,
			moneda: pedidos.moneda,
			precio_total: pedidos.precio_total,
			anticipo: pedidos.anticipo,
			estado: estados.slug
		})
		.from(pedidos)
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(eq(pedidos.id, pedidoId))
		.for('update', { of: pedidos });
	if (!pedido) error(404, 'Pedido no encontrado');
	const [{ pagado }] = await tx
		.select({ pagado: sum(pagos.monto_aplicado).mapWith(Number) })
		.from(pagos)
		.where(eq(pagos.pedido_id, pedidoId));
	const total = pedido.precio_total || 0;
	const saldo = redondearPrecio(total - (pedido.anticipo || 0) - (pagado || 0));
	return { ...pedido, total, saldo };
}

async function ajustarTotalTx(
	tx: Tx,
	pedido: { id: number; total: number; moneda: Moneda },
	ajuste: { tipo: TipoAjuste; monto: number; motivo: string },
	usuarioId: number
) {
	const nuevoTotal = totalAjustado(pedido.total, ajuste.tipo, ajuste.monto);
	await tx
		.update(pedidos)
		.set({ precio_total: nuevoTotal, updated_at: new Date() })
		.where(eq(pedidos.id, pedido.id));
	await registrarAuditoria(tx, {
		entidad: 'pedido',
		entidadId: pedido.id,
		usuarioId,
		accion: 'ajuste',
		detalle: `${ajuste.tipo === 'recargo' ? 'Recargo' : 'Descuento'} de ${formatearMoneda(ajuste.monto, pedido.moneda)}: ${ajuste.motivo}. Total ${formatearMoneda(pedido.total, pedido.moneda)} → ${formatearMoneda(nuevoTotal, pedido.moneda)}`
	});
}

type PagoGuardado = Pick<
	typeof pagos.$inferSelect,
	'monto' | 'moneda' | 'tipo_cambio' | 'metodo_pago' | 'cantidad_cuotas' | 'recibo' | 'fecha_pago'
>;

function describirPago(pago: PagoGuardado) {
	return [
		formatearMoneda(pago.monto, pago.moneda),
		pago.tipo_cambio && pago.moneda === 'ARS' && `TC ${formatearDosDecimales(pago.tipo_cambio)}`,
		pago.metodo_pago === METODO_PAGO.CUOTAS
			? `tarjeta en ${pago.cantidad_cuotas} cuotas`
			: pago.metodo_pago,
		pago.recibo && `Recibo ${pago.recibo}`,
		pago.fecha_pago && formatearFecha(pago.fecha_pago)
	]
		.filter(Boolean)
		.join(' · ');
}

function fechaDelPago(valor: string | undefined, anterior: Date | null | undefined) {
	if (anterior && (!valor || valor === fechaInput(anterior))) return anterior;
	return valor ? fechaDesdeInput(valor) : new Date();
}

async function pagoDelPedido(tx: Tx, pagoId: number, pedidoId: number) {
	const [pago] = await tx
		.select()
		.from(pagos)
		.where(and(eq(pagos.id, pagoId), eq(pagos.pedido_id, pedidoId)))
		.for('update');
	if (!pago) error(404, 'Pago no encontrado');
	if (pago.recibo_id)
		error(400, `Este pago es parte del recibo ${pago.recibo}: se modifica desde Finanzas`);
	return pago;
}

export async function registrarPagoTx(
	tx: Tx,
	data: DatosPago,
	tipoCambio: number | null,
	usuarioId: number
) {
	const pedido = await bloquearPedidoConSaldo(tx, data.pedido_id);
	if (pedido.estado === PEDIDO_SLUG.CANCELADO) invalid('El pedido está cancelado');
	const anterior = data.pago_id ? await pagoDelPedido(tx, data.pago_id, data.pedido_id) : null;
	const saldo = redondearPrecio(pedido.saldo + (anterior?.monto_aplicado ?? 0));
	const aplicado = ajustarAlSaldo(
		montoAplicado(
			{ monto: data.monto, moneda: data.moneda, tipo_cambio: tipoCambio },
			pedido.moneda
		),
		saldo
	);
	if (aplicado > saldo) invalid('El pago excede el saldo del pedido');

	const valores = {
		monto: data.monto,
		moneda: data.moneda,
		tipo_cambio: tipoCambio,
		monto_aplicado: aplicado,
		recibo: data.recibo || null,
		metodo_pago: data.metodo_pago ?? null,
		cantidad_cuotas: data.metodo_pago === 'cuotas' ? (data.cantidad_cuotas ?? null) : null,
		observaciones: data.observaciones || null,
		fecha_pago: fechaDelPago(data.fecha_pago, anterior?.fecha_pago)
	};

	if (anterior) {
		await tx.update(pagos).set(valores).where(eq(pagos.id, anterior.id));
		const antes = describirPago(anterior);
		const despues = describirPago(valores);
		if (antes !== despues || anterior.observaciones !== valores.observaciones) {
			await registrarAuditoria(tx, {
				entidad: 'pedido',
				entidadId: pedido.id,
				usuarioId,
				accion: 'pago',
				detalle: antes === despues ? `${despues}. Observaciones editadas` : `${antes} → ${despues}`
			});
		}
	} else {
		await tx.insert(pagos).values({ pedido_id: data.pedido_id, ...valores });
	}

	const diferencia = redondearPrecio(saldo - aplicado);
	if (data.bonificar_diferencia && diferencia > 0) {
		await ajustarTotalTx(
			tx,
			pedido,
			{ tipo: 'descuento', monto: diferencia, motivo: 'diferencia bonificada al cobrar' },
			usuarioId
		);
	}
}

export async function eliminarPagoTx(
	tx: Tx,
	pedido_id: number,
	pago_id: number,
	usuarioId: number
) {
	const pedido = await bloquearPedidoConSaldo(tx, pedido_id);
	if (pedido.estado === PEDIDO_SLUG.CANCELADO) error(409, 'El pedido está cancelado');
	const pago = await pagoDelPedido(tx, pago_id, pedido_id);
	await tx.delete(pagos).where(eq(pagos.id, pago.id));
	await registrarAuditoria(tx, {
		entidad: 'pedido',
		entidadId: pedido_id,
		usuarioId,
		accion: 'pago_eliminado',
		detalle: describirPago(pago)
	});
}

export async function ajustarPrecioTx(
	tx: Tx,
	data: { pedido_id: number; tipo: TipoAjuste; monto: number; motivo: string },
	usuarioId: number
) {
	const pedido = await bloquearPedidoConSaldo(tx, data.pedido_id);
	if (pedido.estado === PEDIDO_SLUG.CANCELADO) invalid('El pedido está cancelado');
	if (data.tipo === 'descuento' && data.monto > pedido.saldo) {
		invalid(
			`El descuento no puede superar el saldo (${formatearMoneda(pedido.saldo, pedido.moneda)})`
		);
	}
	await ajustarTotalTx(tx, pedido, data, usuarioId);
}
