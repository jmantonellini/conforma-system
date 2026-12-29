import { avisarPago } from './avisos.server';
import { invalid } from '@sveltejs/kit';
import { command, form, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import * as v from 'valibot';
import { getHistorialPedido, getPedidoById } from './pedidos.remote';
import { requireImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { METODO_PAGO } from '#lib/modulos/pedidos/tipos.ts';
import { TIPOS_AJUSTE, requiereTipoCambio } from './pagos';
import {
	ajustarPrecioTx,
	eliminarPagoTx,
	monedaDelPedido,
	pagosDePedido,
	registrarPagoTx
} from './pagos.server';
import { dolarBNA } from '../ventas/moneda.server';
import { MENSAJE_TIPO_CAMBIO, MONEDAS, TIPO_CAMBIO_MINIMO } from '#lib/utils/moneda.ts';

const textoOpcional = v.optional(v.pipe(v.string(), v.trim(), v.maxLength(100)));

const idTexto = v.pipe(v.string(), v.transform(Number), v.number());

const RegistrarPagoSchema = v.object({
	pedido_id: idTexto,
	pago_id: v.optional(idTexto),
	monto: v.pipe(v.number(), v.gtValue(0, 'El monto debe ser mayor a cero')),
	moneda: v.optional(v.picklist(MONEDAS), 'ARS'),
	tipo_cambio: v.optional(v.pipe(v.number(), v.minValue(TIPO_CAMBIO_MINIMO, MENSAJE_TIPO_CAMBIO))),
	fecha_pago: v.optional(v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'))),
	recibo: textoOpcional,
	metodo_pago: v.optional(
		v.picklist([
			METODO_PAGO.EFECTIVO,
			METODO_PAGO.TRANSFERENCIA,
			METODO_PAGO.CHEQUE,
			METODO_PAGO.CUOTAS
		])
	),
	cantidad_cuotas: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
	observaciones: v.optional(v.string()),
	bonificar_diferencia: v.optional(v.boolean(), false)
});

const AjustePrecioSchema = v.object({
	pedido_id: idTexto,
	tipo: v.picklist(TIPOS_AJUSTE),
	monto: v.pipe(v.number(), v.gtValue(0, 'El monto debe ser mayor a cero')),
	motivo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el motivo'), v.maxLength(200))
});

export const getPagosByPedido = query(v.number(), async (pedidoId) => {
	await requirePermission('pedidos', 'view');
	await requireImportes('pedidos');

	return pagosDePedido(db, pedidoId);
});

function refrescarPedido(pedidoId: number) {
	getPedidoById(pedidoId).refresh();
	getPagosByPedido(pedidoId).refresh();
	getHistorialPedido(pedidoId).refresh();
}

export const registrarPago = form(RegistrarPagoSchema, async (data) => {
	await requirePermission('pedidos', 'edit');
	const user = await requireImportes('pedidos');

	if (data.metodo_pago === 'cuotas' && !data.cantidad_cuotas) {
		invalid('Indicá la cantidad de cuotas');
	}

	const monedaPedido = await monedaDelPedido(db, data.pedido_id);
	const conCambio = requiereTipoCambio(data.moneda, monedaPedido);
	const tipoCambio = conCambio ? (data.tipo_cambio ?? (await dolarBNA())?.venta ?? null) : null;
	if (conCambio && !tipoCambio) {
		invalid('No se pudo obtener el dólar BNA. Ingresá el tipo de cambio manualmente.');
	}

	await db.transaction((tx) => registrarPagoTx(tx, data, tipoCambio, user.id));

	if (!data.pago_id) await avisarPago(data.pedido_id, data.monto, data.moneda, user.id);
	refrescarPedido(data.pedido_id);
	return { success: true };
});

export const eliminarPago = command(
	v.object({ pedido_id: v.number(), pago_id: v.number() }),
	async ({ pedido_id, pago_id }) => {
		const user = await requirePermission('pedidos', 'edit');
		await requireImportes('pedidos');

		await db.transaction((tx) => eliminarPagoTx(tx, pedido_id, pago_id, user.id));

		refrescarPedido(pedido_id);
	}
);

export const ajustarPrecio = form(AjustePrecioSchema, async (data) => {
	const user = await requirePermission('pedidos', 'edit');
	await requireImportes('pedidos');

	await db.transaction((tx) => ajustarPrecioTx(tx, data, user.id));

	refrescarPedido(data.pedido_id);
	return { success: true };
});
