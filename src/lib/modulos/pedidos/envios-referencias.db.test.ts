import { describe, expect, it } from 'vitest';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, crearEstado, crearPedidoDePrueba } from '#lib/server/db/prueba-datos.ts';
import { bloquearPedidoTx } from './envios.server';

describe('bloquearPedidoTx', () => {
	it('acepta un pedido propio y rechaza uno de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const crear = async (contacto_id: number) => {
				const estado = await crearEstado(tx, 'pendiente');
				return crearPedidoDePrueba(tx, { contacto_id, estado_id: estado.id });
			};
			const propio = await crear(empresa.cliente.id);
			const otro = await comoEmpresa(tx, ajena, empresa, () => crear(ajena.cliente.id));

			await expect(bloquearPedidoTx(tx, propio.id)).resolves.toBeUndefined();
			await expect(bloquearPedidoTx(tx, otro.id)).rejects.toMatchObject({ status: 404 });
		}));
});
