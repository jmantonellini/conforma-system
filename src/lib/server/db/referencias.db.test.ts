import { describe, expect, it } from 'vitest';
import { conBaseDePrueba } from './prueba';
import { exigirExistentes } from './referencias';
import { contactos, empleados } from './schema';

describe('exigirExistentes', () => {
	it('acepta ids de la empresa, repetidos o sin valor', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const ids = [empresa.cliente.id, empresa.cliente.id, null];
			await expect(exigirExistentes(tx, contactos, ids, 'No')).resolves.toBeUndefined();
			await expect(exigirExistentes(tx, empleados, undefined, 'No')).resolves.toBeUndefined();
		}));

	it('acepta un registro inactivo', () =>
		conBaseDePrueba(async ({ tx }) => {
			const [inactivo] = await tx
				.insert(contactos)
				.values({ razon_social: 'Viejo', activo: false })
				.returning();
			await expect(exigirExistentes(tx, contactos, inactivo.id, 'No')).resolves.toBeUndefined();
		}));

	it('rechaza un id de otra empresa aunque venga con uno propio', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			await expect(
				exigirExistentes(
					tx,
					contactos,
					[empresa.cliente.id, ajena.cliente.id],
					'Cliente no encontrado'
				)
			).rejects.toMatchObject({ status: 404, body: { message: 'Cliente no encontrado' } });
		}));
});
