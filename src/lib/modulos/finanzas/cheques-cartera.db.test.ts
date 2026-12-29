import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa } from '#lib/server/db/prueba-datos.ts';
import { cheques } from '#lib/server/db/schema/index.ts';
import { chequesEnCarteraTx } from './tesoreria.server';

async function crearCheque(tx: Tx, valores: Partial<typeof cheques.$inferInsert> = {}) {
	const [cheque] = await tx
		.insert(cheques)
		.values({ banco: 'Nación', numero: '1', fecha_pago: new Date(), importe: 100, ...valores })
		.returning();
	return cheque.id;
}

describe('chequesEnCarteraTx', () => {
	it('rechaza el mismo cheque repetido', () =>
		conBaseDePrueba(async ({ tx }) => {
			const uno = await crearCheque(tx);
			const dos = await crearCheque(tx, { numero: '2' });
			await expect(chequesEnCarteraTx(tx, [uno, dos], 'ARS')).resolves.toHaveLength(2);
			await expect(chequesEnCarteraTx(tx, [uno, uno], 'ARS')).rejects.toMatchObject({
				status: 400
			});
		}));

	it('rechaza cheques de otra empresa, de otra moneda o fuera de cartera', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const deOtra = await comoEmpresa(tx, ajena, empresa, () => crearCheque(tx));
			const enDolares = await crearCheque(tx, { moneda: 'USD' });
			const endosado = await crearCheque(tx, { estado: 'endosado' });
			for (const id of [deOtra, enDolares, endosado]) {
				await expect(chequesEnCarteraTx(tx, [id], 'ARS')).rejects.toMatchObject({ status: 400 });
			}
		}));
});
