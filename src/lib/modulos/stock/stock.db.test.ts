import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import type { EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	conDb,
	crearClienteDePrueba,
	crearEstado,
	crearLineaDePrueba,
	crearPedidoDePrueba,
	crearProductoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import {
	movimientos_stock,
	reservas_stock,
	ubicaciones_stock
} from '#lib/server/db/schema/index.ts';
import {
	obtenerStockDisponibilidadService,
	obtenerStockDisponibleTx,
	obtenerUbicacionCentral,
	obtenerUbicacionDistribuidor,
	procesarReservasPedidoTx,
	registrarMovimientoStockServicio,
	reservarStockParaLineaTx
} from './stock.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function preparar(tx: Tx, empresa: EmpresaDePrueba, ingreso = 10) {
	const [deposito] = await tx
		.insert(ubicaciones_stock)
		.values({ tipo: 'deposito', nombre: 'Central' })
		.returning();
	const producto = await crearProductoDePrueba(tx);
	const estado = await crearEstado(tx, 'ingresado');
	const pedido = await crearPedidoDePrueba(tx, {
		contacto_id: empresa.cliente.id,
		estado_id: estado.id
	});
	const linea = await crearLineaDePrueba(tx, pedido.id, { producto_id: producto.id });
	const mover = (valores: Partial<Parameters<typeof registrarMovimientoStockServicio>[0]> = {}) =>
		registrarMovimientoStockServicio({
			tipo: 'ingreso',
			productoId: producto.id,
			cantidad: ingreso,
			usuarioId: empresa.usuario.id,
			...valores
		});
	if (ingreso) await mover();
	return { deposito, producto, pedido, linea, mover };
}

const disponible = (tx: Tx, productoId: number, ubicacionId: number) =>
	obtenerStockDisponibleTx(tx, productoId, ubicacionId);

describe('ubicaciones de stock', () => {
	it('exige un depósito central propio', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			await comoEmpresa(tx, ajena, empresa, () =>
				tx.insert(ubicaciones_stock).values({ tipo: 'deposito', nombre: 'Ajeno' })
			);
			await expect(obtenerUbicacionCentral(tx)).rejects.toMatchObject({ status: 400 });
		}));

	it('crea una sola ubicación por distribuidor y rechaza contactos que no lo son o son ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const distribuidor = await crearClienteDePrueba(tx, { es_distribuidor: true });
			const otro = await comoEmpresa(tx, ajena, empresa, () =>
				crearClienteDePrueba(tx, { es_distribuidor: true })
			);
			const primera = await obtenerUbicacionDistribuidor(tx, distribuidor.id);
			expect(await obtenerUbicacionDistribuidor(tx, distribuidor.id)).toBe(primera);
			await expect(obtenerUbicacionDistribuidor(tx, empresa.cliente.id)).rejects.toMatchObject({
				status: 400
			});
			await expect(obtenerUbicacionDistribuidor(tx, otro.id)).rejects.toMatchObject({
				status: 400
			});
		}));
});

describe('reservas', () => {
	it('descuenta lo reservado y no deja sobrevender', () =>
		conDb(async ({ tx, empresa }) => {
			const { deposito, producto, pedido, linea, mover } = await preparar(tx, empresa);
			await reservarStockParaLineaTx(tx, {
				lineaPedidoId: linea.id,
				productoId: producto.id,
				ubicacionId: deposito.id,
				cantidad: 7
			});
			expect(await disponible(tx, producto.id, deposito.id)).toBe(3);

			const otra = await crearLineaDePrueba(tx, pedido.id, { producto_id: producto.id });
			await expect(
				reservarStockParaLineaTx(tx, {
					lineaPedidoId: otra.id,
					productoId: producto.id,
					ubicacionId: deposito.id,
					cantidad: 4
				})
			).rejects.toMatchObject({ status: 400 });
			await expect(mover({ tipo: 'ajuste_salida', cantidad: 4 })).rejects.toMatchObject({
				status: 400
			});
		}));

	it('consume una sola vez y genera la venta del pedido', () =>
		conDb(async ({ tx, empresa }) => {
			const { deposito, producto, pedido, linea } = await preparar(tx, empresa);
			await reservarStockParaLineaTx(tx, {
				lineaPedidoId: linea.id,
				productoId: producto.id,
				ubicacionId: deposito.id,
				cantidad: 4
			});
			await procesarReservasPedidoTx(tx, pedido.id, 'consumir', empresa.usuario.id);
			await procesarReservasPedidoTx(tx, pedido.id, 'consumir', empresa.usuario.id);

			const ventas = await tx
				.select()
				.from(movimientos_stock)
				.where(eq(movimientos_stock.linea_pedido_id, linea.id));
			expect(ventas).toHaveLength(1);
			expect(ventas[0]).toMatchObject({ tipo: 'venta_pedido', cantidad: 4 });
			expect(await disponible(tx, producto.id, deposito.id)).toBe(6);
			const [reserva] = await tx.select().from(reservas_stock);
			expect(reserva.estado).toBe('consumida');
		}));

	it('liberar devuelve el disponible sin mover stock', () =>
		conDb(async ({ tx, empresa }) => {
			const { deposito, producto, pedido, linea } = await preparar(tx, empresa);
			await reservarStockParaLineaTx(tx, {
				lineaPedidoId: linea.id,
				productoId: producto.id,
				ubicacionId: deposito.id,
				cantidad: 4
			});
			await procesarReservasPedidoTx(tx, pedido.id, 'liberar', empresa.usuario.id);

			expect(await disponible(tx, producto.id, deposito.id)).toBe(10);
			expect(await tx.select().from(movimientos_stock)).toHaveLength(1);
			const [reserva] = await tx.select().from(reservas_stock);
			expect(reserva.estado).toBe('liberada');
		}));
});

describe('movimientos manuales', () => {
	it('transfiere al distribuidor y vuelve, con los saldos por ubicación', () =>
		conDb(async ({ tx, empresa }) => {
			const { deposito, producto, mover } = await preparar(tx, empresa);
			const distribuidor = await crearClienteDePrueba(tx, { es_distribuidor: true });
			await mover({ tipo: 'transferencia', cantidad: 6, distribuidorId: distribuidor.id });
			await mover({ tipo: 'devolucion', cantidad: 2, distribuidorId: distribuidor.id });
			await expect(
				mover({ tipo: 'devolucion', cantidad: 5, distribuidorId: distribuidor.id })
			).rejects.toMatchObject({ status: 400 });

			const { balances } = await obtenerStockDisponibilidadService();
			expect(
				balances
					.filter((balance) => balance.producto_id === producto.id)
					.map((balance) => [balance.ubicacion_id === deposito.id, balance.disponible])
					.sort()
			).toEqual([
				[false, 4],
				[true, 6]
			]);
		}));

	it('exige distribuidor y rechaza productos ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { mover } = await preparar(tx, empresa);
			const otro = await comoEmpresa(tx, ajena, empresa, () => crearProductoDePrueba(tx));
			await expect(mover({ tipo: 'transferencia', cantidad: 1 })).rejects.toMatchObject({
				status: 400
			});
			await expect(mover({ productoId: otro.id })).rejects.toMatchObject({ status: 404 });
		}));

	it('una ubicación ajena no se puede consultar', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { producto } = await preparar(tx, empresa, 0);
			const [ajenaUbicacion] = await comoEmpresa(tx, ajena, empresa, () =>
				tx.insert(ubicaciones_stock).values({ tipo: 'deposito', nombre: 'Ajeno' }).returning()
			);
			await expect(disponible(tx, producto.id, ajenaUbicacion.id)).rejects.toMatchObject({
				status: 404
			});
		}));
});
