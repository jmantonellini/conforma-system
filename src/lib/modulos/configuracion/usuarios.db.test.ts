import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import { usuarios } from '#lib/server/db/schema/index.ts';
import { exigirReferenciasUsuarioTx, exigirUsuarioModificableTx } from './usuarios.server';

describe('usuarios', () => {
	it('solo otro usuario de plataforma puede modificar a uno de plataforma', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const comun = { es_plataforma: false };
			const plataforma = { es_plataforma: true };
			const { id } = empresa.usuario;
			await expect(exigirUsuarioModificableTx(tx, comun, id)).resolves.toBeUndefined();

			await tx.update(usuarios).set({ es_plataforma: true }).where(eq(usuarios.id, id));
			await expect(exigirUsuarioModificableTx(tx, comun, id)).rejects.toMatchObject({
				status: 403
			});
			await expect(exigirUsuarioModificableTx(tx, plataforma, id)).resolves.toBeUndefined();
		}));

	it('rechaza usuarios, roles y empleados de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			await expect(
				exigirUsuarioModificableTx(tx, { es_plataforma: true }, ajena.usuario.id)
			).rejects.toMatchObject({ status: 404 });
			await expect(
				exigirReferenciasUsuarioTx(tx, { rol_id: ajena.usuario.rol_id })
			).rejects.toMatchObject({ status: 404 });
			await expect(
				exigirReferenciasUsuarioTx(tx, { empleado_id: ajena.empleado.id })
			).rejects.toMatchObject({ status: 404 });
			await expect(
				exigirReferenciasUsuarioTx(tx, {
					rol_id: empresa.usuario.rol_id,
					empleado_id: empresa.empleado.id
				})
			).resolves.toBeUndefined();
		}));
});
