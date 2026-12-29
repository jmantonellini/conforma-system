import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import {
	comoEmpresa,
	conDb,
	crearEstado,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import type { EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import { pagos, pedidos } from '#lib/server/db/schema/index.ts';
import {
	ajustarPrecioTx,
	eliminarPagoTx,
	monedaDelPedido,
	pagosDePedido,
	registrarPagoTx
} from './pagos.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function crear(tx: Tx, empresa: EmpresaDePrueba, slug = 'ingresado') {
	const estado = await crearEstado(tx, slug);
	return crearPedidoDePrueba(tx, {
		contacto_id: empresa.cliente.id,
		estado_id: estado.id,
		moneda: 'ARS'
	});
}

const pago = (pedido_id: number, monto: number) => ({
	pedido_id,
	monto,
	moneda: 'ARS' as const,
	bonificar_diferencia: false
});

const total = async (tx: Tx, id: number) =>
	(await tx.select().from(pedidos).where(eq(pedidos.id, id)))[0].precio_total;

describe('pagos del pedido', () => {
	it('registra, edita, bonifica la diferencia y elimina', () =>
		conDb(async ({ tx, empresa }) => {
			const pedido = await crear(tx, empresa);
			const usuario = empresa.usuario.id;
			await registrarPagoTx(tx, pago(pedido.id, 400), null, usuario);
			await expect(registrarPagoTx(tx, pago(pedido.id, 700), null, usuario)).rejects.toMatchObject({
				issues: [{ message: 'El pago excede el saldo del pedido' }]
			});
			const [primero] = (await pagosDePedido(tx, pedido.id)).pagos;
			await registrarPagoTx(
				tx,
				{ ...pago(pedido.id, 990), pago_id: primero.id, bonificar_diferencia: true },
				null,
				usuario
			);
			expect(await pagosDePedido(tx, pedido.id)).toMatchObject({
				total: 990,
				saldo: 0,
				totalPagado: 990,
				estado: 'pagado'
			});
			await eliminarPagoTx(tx, pedido.id, primero.id, usuario);
			expect((await pagosDePedido(tx, pedido.id)).totalPagado).toBe(0);
		}));

	it('limita el descuento al saldo y no deja tocar un pedido cancelado', () =>
		conDb(async ({ tx, empresa }) => {
			const usuario = empresa.usuario.id;
			const pedido = await crear(tx, empresa);
			const ajuste = { pedido_id: pedido.id, tipo: 'descuento' as const, motivo: 'Acuerdo' };
			await expect(ajustarPrecioTx(tx, { ...ajuste, monto: 2000 }, usuario)).rejects.toThrow();
			await ajustarPrecioTx(tx, { ...ajuste, monto: 100 }, usuario);
			expect(await total(tx, pedido.id)).toBe(900);

			const cancelado = await crear(tx, empresa, 'cancelado');
			await expect(registrarPagoTx(tx, pago(cancelado.id, 1), null, usuario)).rejects.toMatchObject(
				{ issues: [{ message: 'El pedido está cancelado' }] }
			);
			await expect(eliminarPagoTx(tx, cancelado.id, 1, usuario)).rejects.toMatchObject({
				status: 409
			});
		}));

	it('rechaza pedidos y pagos de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const usuario = empresa.usuario.id;
			const propio = await crear(tx, empresa);
			const { otro, cobro } = await comoEmpresa(tx, ajena, empresa, async () => {
				const otro = await crear(tx, ajena);
				const [cobro] = await tx
					.insert(pagos)
					.values({ pedido_id: otro.id, monto: 10, moneda: 'ARS', monto_aplicado: 10 })
					.returning();
				return { otro, cobro };
			});

			await expect(monedaDelPedido(tx, otro.id)).rejects.toMatchObject({ status: 404 });
			await expect(registrarPagoTx(tx, pago(otro.id, 1), null, usuario)).rejects.toMatchObject({
				status: 404
			});
			await expect(
				registrarPagoTx(tx, { ...pago(propio.id, 1), pago_id: cobro.id }, null, usuario)
			).rejects.toMatchObject({ status: 404 });
			await expect(eliminarPagoTx(tx, propio.id, cobro.id, usuario)).rejects.toMatchObject({
				status: 404
			});
			await expect(
				ajustarPrecioTx(tx, { pedido_id: otro.id, tipo: 'recargo', monto: 1, motivo: 'x' }, usuario)
			).rejects.toMatchObject({ status: 404 });
			expect((await pagosDePedido(tx, otro.id)).pagos).toEqual([]);
		}));
});
