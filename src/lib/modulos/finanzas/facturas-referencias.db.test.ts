import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	crearClienteDePrueba,
	crearEstado,
	crearLineaDePrueba,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import { referenciasDeFacturaTx } from './facturas.server';

async function crearPedido(tx: Tx, contacto_id: number) {
	const estado = await crearEstado(tx, `estado-${contacto_id}`);
	const pedido = await crearPedidoDePrueba(tx, { contacto_id, estado_id: estado.id });
	const linea = await crearLineaDePrueba(tx, pedido.id);
	return { pedido, linea };
}

describe('referenciasDeFacturaTx', () => {
	it('conserva el pedido y sus líneas, y descarta líneas que no son suyas', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { pedido, linea } = await crearPedido(tx, empresa.cliente.id);
			const otro = await crearClienteDePrueba(tx);
			const deOtro = await crearPedido(tx, otro.id);

			await expect(
				referenciasDeFacturaTx(tx, {
					contacto_id: empresa.cliente.id,
					pedido_id: pedido.id,
					pedidoAsociado: null,
					lineas: [{ linea_pedido_id: linea.id }, { linea_pedido_id: deOtro.linea.id }, {}]
				})
			).resolves.toEqual({ pedido_id: pedido.id, lineas: [linea.id, null, null] });
		}));

	it('no vincula el pedido de otro cliente, salvo que venga de la factura asociada', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { pedido, linea } = await crearPedido(tx, empresa.cliente.id);
			const otro = await crearClienteDePrueba(tx);
			const datos = {
				contacto_id: otro.id,
				pedido_id: pedido.id,
				pedidoAsociado: null,
				lineas: [{ linea_pedido_id: linea.id }]
			};

			await expect(referenciasDeFacturaTx(tx, datos)).resolves.toEqual({
				pedido_id: null,
				lineas: [null]
			});
			await expect(
				referenciasDeFacturaTx(tx, { ...datos, pedidoAsociado: pedido.id })
			).resolves.toEqual({ pedido_id: pedido.id, lineas: [linea.id] });
		}));

	it('rechaza un pedido de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const { pedido } = await comoEmpresa(tx, ajena, empresa, () =>
				crearPedido(tx, ajena.cliente.id)
			);
			await expect(
				referenciasDeFacturaTx(tx, {
					contacto_id: empresa.cliente.id,
					pedido_id: pedido.id,
					pedidoAsociado: null,
					lineas: []
				})
			).rejects.toMatchObject({ status: 404 });
		}));
});
