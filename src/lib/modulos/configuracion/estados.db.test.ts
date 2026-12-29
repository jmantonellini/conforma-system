import { describe, expect, it } from 'vitest';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, crearEstado } from '#lib/server/db/prueba-datos.ts';
import { flujoDeTransicionTx } from './estados.server';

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
