import { describe, expect, it } from 'vitest';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	crearClienteDePrueba,
	crearEstado,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import {
	crearTransicionTx,
	eliminarEstadoTx,
	flujoDeTransicionTx,
	guardarEstadoTx,
	listarTransicionesTx
} from './estados.server';

describe('flujoDeTransicionTx', () => {
	it('exige dos estados propios del mismo flujo', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const pendiente = await crearEstado(tx, 'pendiente');
			const listo = await crearEstado(tx, 'listo');
			const cotizada = await crearEstado(tx, 'cotizada', 'cotizacion');
			const otro = await comoEmpresa(tx, ajena, empresa, () => crearEstado(tx, 'ajeno'));

			await expect(flujoDeTransicionTx(tx, pendiente.id, listo.id)).resolves.toBe('pedido');
			await expect(flujoDeTransicionTx(tx, pendiente.id, cotizada.id)).rejects.toMatchObject({
				status: 400
			});
			await expect(flujoDeTransicionTx(tx, pendiente.id, otro.id)).rejects.toMatchObject({
				status: 404
			});
		}));
});

describe('estados', () => {
	it('no crea transiciones repetidas ni hacia el mismo estado', () =>
		conBaseDePrueba(async ({ tx }) => {
			const pendiente = await crearEstado(tx, 'pendiente');
			const listo = await crearEstado(tx, 'listo');
			await expect(crearTransicionTx(tx, pendiente.id, pendiente.id)).rejects.toMatchObject({
				status: 400
			});
			await expect(crearTransicionTx(tx, pendiente.id, listo.id)).resolves.toMatchObject({
				flujo: 'pedido'
			});
			await expect(crearTransicionTx(tx, pendiente.id, listo.id)).rejects.toMatchObject({
				status: 409
			});
			expect(await listarTransicionesTx(tx, 'pedido')).toHaveLength(1);
		}));

	it('no elimina un estado en uso ni toca los de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const usado = await crearEstado(tx, 'usado');
			const libre = await crearEstado(tx, 'libre');
			const cliente = await crearClienteDePrueba(tx);
			await crearPedidoDePrueba(tx, { contacto_id: cliente.id, estado_id: usado.id });
			const otro = await comoEmpresa(tx, ajena, empresa, () => crearEstado(tx, 'ajeno'));

			await expect(eliminarEstadoTx(tx, usado.id)).rejects.toMatchObject({ status: 409 });
			await expect(eliminarEstadoTx(tx, otro.id)).rejects.toMatchObject({ status: 404 });
			await expect(
				guardarEstadoTx(tx, {
					id: otro.id,
					flujo: 'pedido',
					nombre: 'x',
					slug: 'x',
					grupo: 'x',
					orden: 1
				})
			).resolves.toBeUndefined();
			await expect(eliminarEstadoTx(tx, libre.id)).resolves.toBe('pedido');
		}));
});
