import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import type { EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	cobrarFactura,
	comoEmpresa,
	conDb,
	crearClienteDePrueba,
	crearEstado,
	crearFacturaDePrueba,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import { facturas, logs_sistema } from '#lib/server/db/schema/index.ts';
import { desvincularPedido, pedidosVinculables, vincularPedido } from './facturas-vinculo.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function preparar(tx: Tx, empresa: EmpresaDePrueba) {
	const estado = await crearEstado(tx, 'ingresado');
	const base = { contacto_id: empresa.cliente.id, estado_id: estado.id };
	const pedido = await crearPedidoDePrueba(tx, base);
	const factura = await crearFacturaDePrueba(tx, empresa.cliente.id);
	const vincular = (facturaId = factura.id, pedidoId = pedido.id) =>
		vincularPedido(facturaId, pedidoId, empresa.usuario.id);
	return { base, pedido, factura, vincular };
}

const vinculos = async (tx: Tx) =>
	(await tx.select().from(facturas).orderBy(facturas.id)).map((f) => f.pedido_id);

describe('vincular facturas a pedidos', () => {
	it('mueve la factura con sus notas de crédito y lo deja auditado', () =>
		conDb(async ({ tx, empresa }) => {
			const { pedido, factura, vincular } = await preparar(tx, empresa);
			await crearFacturaDePrueba(tx, empresa.cliente.id, {
				tipo: 'NCA',
				total: 100,
				factura_asociada_id: factura.id
			});
			await vincular();
			expect(await vinculos(tx)).toEqual([pedido.id, pedido.id]);
			await expect(vincular()).rejects.toMatchObject({ status: 409 });

			expect(await desvincularPedido(factura.id, empresa.usuario.id)).toBe(pedido.id);
			expect(await vinculos(tx)).toEqual([null, null]);
			await expect(desvincularPedido(factura.id, empresa.usuario.id)).rejects.toMatchObject({
				status: 409
			});
			expect((await tx.select().from(logs_sistema)).map((l) => l.accion).sort()).toEqual([
				'factura_desvinculada',
				'factura_vinculada'
			]);
		}));

	it('rechaza facturas cobradas, pero no por un recibo anulado', () =>
		conDb(async ({ tx, empresa }) => {
			const { factura, vincular } = await preparar(tx, empresa);
			const cobrada = await crearFacturaDePrueba(tx, empresa.cliente.id);
			const previa = await crearFacturaDePrueba(tx, empresa.cliente.id, { cobrado_previo: 1 });
			await cobrarFactura(tx, empresa.cliente.id, cobrada.id, 10);
			await cobrarFactura(tx, empresa.cliente.id, factura.id, 10, true);
			await expect(vincular(cobrada.id)).rejects.toMatchObject({ status: 409 });
			await expect(vincular(previa.id)).rejects.toMatchObject({ status: 409 });
			await vincular();
		}));

	it('solo facturas autorizadas y solo pedidos cobrables del mismo cliente', () =>
		conDb(async ({ tx, empresa }) => {
			const { base, factura, vincular } = await preparar(tx, empresa);
			const pendiente = await crearFacturaDePrueba(tx, empresa.cliente.id, {
				estado: 'pendiente'
			});
			const nota = await crearFacturaDePrueba(tx, empresa.cliente.id, { tipo: 'NCA' });
			const otroCliente = await crearClienteDePrueba(tx);
			const cancelado = await crearEstado(tx, 'cancelado');
			const noCobrables = [
				await crearPedidoDePrueba(tx, { ...base, historico: true }),
				await crearPedidoDePrueba(tx, { ...base, estado_id: cancelado.id }),
				await crearPedidoDePrueba(tx, { ...base, contacto_id: otroCliente.id })
			];
			await expect(vincular(pendiente.id)).rejects.toMatchObject({ status: 400 });
			await expect(vincular(nota.id)).rejects.toMatchObject({ status: 400 });
			for (const pedido of noCobrables) {
				await expect(vincular(factura.id, pedido.id)).rejects.toMatchObject({ status: 404 });
			}
			expect(await pedidosVinculables(factura.id)).toHaveLength(1);
		}));

	it('no toca facturas ni pedidos de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { factura, vincular } = await preparar(tx, empresa);
			const otra = await comoEmpresa(tx, ajena, empresa, () => preparar(tx, ajena));
			await expect(vincular(otra.factura.id)).rejects.toMatchObject({ status: 404 });
			await expect(vincular(factura.id, otra.pedido.id)).rejects.toMatchObject({ status: 404 });
			await expect(pedidosVinculables(otra.factura.id)).rejects.toMatchObject({ status: 404 });
		}));
});
