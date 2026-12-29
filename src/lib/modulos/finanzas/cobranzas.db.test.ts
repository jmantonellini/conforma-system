import { describe, expect, it, vi } from 'vitest';
import {
	cobrarFactura,
	comoEmpresa,
	conDb,
	crearClienteDePrueba,
	crearEstado,
	crearFacturaDePrueba,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import { pagos } from '#lib/server/db/schema/index.ts';
import {
	bloquearFacturas,
	bloquearPedidos,
	clienteExiste,
	facturasConSaldo,
	pedidosConSaldo,
	pendientesDeClientes
} from './cobranzas.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

const saldos = async (contactoId: number) =>
	(await facturasConSaldo(contactoId)).map((f) => [f.id, f.saldo, f.credito]);

describe('saldo de facturas', () => {
	it('descuenta cobros no anulados, cobrado previo y notas de crédito asociadas', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const factura = await crearFacturaDePrueba(tx, id, { cobrado_previo: 100 });
			await crearFacturaDePrueba(tx, id, {
				tipo: 'NCA',
				total: 200,
				factura_asociada_id: factura.id
			});
			await crearFacturaDePrueba(tx, id, { estado: 'pendiente' });
			await cobrarFactura(tx, id, factura.id, 300);
			await cobrarFactura(tx, id, factura.id, 50, true);
			expect(await saldos(id)).toEqual([[factura.id, 400, false]]);
			await cobrarFactura(tx, id, factura.id, 400);
			expect(await saldos(id)).toEqual([]);
		}));

	it('una nota de crédito suelta queda a favor del cliente', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const nota = await crearFacturaDePrueba(tx, id, { tipo: 'NCA', total: 200 });
			await cobrarFactura(tx, id, nota.id, 50);
			expect(await saldos(id)).toEqual([[nota.id, 150, true]]);
		}));

	it('bloquea solo facturas propias, del cliente, autorizadas y sin pedido', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const pedido = await crearPedidoDePrueba(tx, { contacto_id: id, estado_id: estado.id });
			const otroCliente = await crearClienteDePrueba(tx);
			const factura = await crearFacturaDePrueba(tx, id);
			const invalidas = [
				await crearFacturaDePrueba(tx, otroCliente.id),
				await crearFacturaDePrueba(tx, id, { pedido_id: pedido.id }),
				await crearFacturaDePrueba(tx, id, { estado: 'pendiente' })
			];
			const otra = await comoEmpresa(tx, ajena, empresa, () =>
				crearFacturaDePrueba(tx, ajena.cliente.id)
			);
			expect((await bloquearFacturas(tx, id, [factura.id])).get(factura.id)?.saldo).toBe(1000);
			for (const invalida of invalidas) {
				await expect(bloquearFacturas(tx, id, [invalida.id])).rejects.toMatchObject({
					status: 400
				});
			}
			await expect(bloquearFacturas(tx, id, [otra.id])).rejects.toMatchObject({ status: 404 });
		}));
});

describe('saldo de pedidos', () => {
	it('descuenta anticipo y pagos, y omite históricos y cancelados', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const cancelado = await crearEstado(tx, 'cancelado');
			const base = { contacto_id: id, estado_id: estado.id };
			const pedido = await crearPedidoDePrueba(tx, { ...base, anticipo: 100 });
			await tx.insert(pagos).values({ pedido_id: pedido.id, monto: 250, monto_aplicado: 250 });
			await crearPedidoDePrueba(tx, { ...base, historico: true });
			await crearPedidoDePrueba(tx, { ...base, estado_id: cancelado.id });
			await crearPedidoDePrueba(tx, { ...base, anticipo: 1000 });

			expect((await pedidosConSaldo(id)).map((p) => [p.id, p.pagado, p.saldo])).toEqual([
				[pedido.id, 350, 650]
			]);
			expect((await bloquearPedidos(tx, id, [pedido.id])).get(pedido.id)?.saldo).toBe(650);
		}));

	it('junta pedidos y facturas pendientes sin lo de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const entregado = await crearEstado(tx, 'entregado');
			const viejo = new Date(Date.now() - 40 * 86_400_000);
			await crearPedidoDePrueba(tx, { contacto_id: id, estado_id: estado.id });
			await crearPedidoDePrueba(tx, {
				contacto_id: id,
				estado_id: entregado.id,
				fecha_pedido: viejo
			});
			await crearFacturaDePrueba(tx, id);
			await crearFacturaDePrueba(tx, id, { tipo: 'NCA', total: 10 });
			await comoEmpresa(tx, ajena, empresa, () => crearFacturaDePrueba(tx, ajena.cliente.id));

			expect(await pendientesDeClientes()).toHaveLength(4);
			expect(await pendientesDeClientes({ entrega: 'sin_entregar' })).toHaveLength(1);
			expect(await pendientesDeClientes({ entrega: 'entregado' })).toHaveLength(2);
			expect(await pendientesDeClientes({ antiguedad: '30' })).toHaveLength(1);
		}));

	it('rechaza pedidos de otro cliente, cancelados o ajenos, y clientes ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const cancelado = await crearEstado(tx, 'cancelado');
			const otroCliente = await crearClienteDePrueba(tx);
			const invalidos = [
				await crearPedidoDePrueba(tx, { contacto_id: otroCliente.id, estado_id: estado.id }),
				await crearPedidoDePrueba(tx, { contacto_id: id, estado_id: cancelado.id })
			];
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const ajeno = await crearEstado(tx, 'ingresado');
				return crearPedidoDePrueba(tx, { contacto_id: ajena.cliente.id, estado_id: ajeno.id });
			});
			for (const pedido of invalidos) {
				await expect(bloquearPedidos(tx, id, [pedido.id])).rejects.toMatchObject({ status: 400 });
			}
			await expect(bloquearPedidos(tx, id, [otro.id])).rejects.toMatchObject({ status: 404 });
			await expect(clienteExiste(tx, ajena.cliente.id)).rejects.toMatchObject({ status: 404 });
		}));

	it('no deja cobrar un pedido histórico', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const pedido = await crearPedidoDePrueba(tx, {
				contacto_id: id,
				estado_id: estado.id,
				historico: true
			});
			await expect(bloquearPedidos(tx, id, [pedido.id])).rejects.toMatchObject({ status: 400 });
		}));
});
