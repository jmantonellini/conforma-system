import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { conBaseDePrueba, crearInsumoDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa } from '#lib/server/db/prueba-datos.ts';
import { grupos_reposicion, insumos, reglas_reposicion } from '#lib/server/db/schema/index.ts';
import {
	eliminarReglaTx,
	guardarGrupoTx,
	guardarReglaTx,
	gruposReposicion,
	reposicionDeInsumo
} from './reposicion-reglas.server';

const limites = { minimo: 10, maximo: 30, multiplo: 1 };
const reglas = (tx: Tx) => tx.select().from(reglas_reposicion);
const grupoDe = async (tx: Tx, id: number) =>
	(
		await tx.select({ grupo: insumos.grupo_reposicion_id }).from(insumos).where(eq(insumos.id, id))
	)[0].grupo;

describe('mínimos y máximos', () => {
	it('guarda en el depósito predeterminado y no repite la regla', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const regla = { insumo_id: insumo.id, para_grupo: false, ...limites };
			await guardarReglaTx(tx, regla);
			const [guardada] = await reglas(tx);
			expect(guardada).toMatchObject({ deposito_id: empresa.deposito.id, insumo_id: insumo.id });
			expect(guardada.avisada_at).not.toBeNull();

			await expect(guardarReglaTx(tx, regla)).rejects.toMatchObject({ status: 400 });
			await guardarReglaTx(tx, { ...regla, id: guardada.id, maximo: 40 });
			expect((await reglas(tx)).map((r) => r.maximo)).toEqual([40]);
		}));

	it('rechaza límites cruzados, depósitos ajenos y grupos inexistentes', () =>
		conBaseDePrueba(async ({ tx, ajena }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const regla = { insumo_id: insumo.id, para_grupo: false, ...limites };
			for (const cambios of [
				{ maximo: 5 },
				{ deposito_id: ajena.deposito.id },
				{ para_grupo: true }
			]) {
				await expect(guardarReglaTx(tx, { ...regla, ...cambios })).rejects.toMatchObject({
					status: 400
				});
			}
			expect(await reglas(tx)).toEqual([]);
		}));

	it('no edita la regla de otro insumo', () =>
		conBaseDePrueba(async ({ tx }) => {
			const [uno, otro] = [await crearInsumoDePrueba(tx), await crearInsumoDePrueba(tx)];
			await guardarReglaTx(tx, { insumo_id: uno.id, para_grupo: false, ...limites });
			const [{ id }] = await reglas(tx);
			await expect(
				guardarReglaTx(tx, { id, insumo_id: otro.id, para_grupo: false, ...limites })
			).rejects.toMatchObject({ status: 404 });
		}));
});

describe('grupos de reemplazo', () => {
	it('comparte la regla y se elimina cuando sale el último insumo', () =>
		conBaseDePrueba(async ({ tx }) => {
			const uno = await crearInsumoDePrueba(tx);
			const otro = await crearInsumoDePrueba(tx, { unidad_id: uno.unidad_id });
			await guardarGrupoTx(tx, { insumo_id: uno.id, grupo_id: null, nombre: 'Franelas' });
			const grupo = await grupoDe(tx, uno.id);
			await guardarGrupoTx(tx, { insumo_id: otro.id, grupo_id: grupo, nombre: '' });
			await guardarReglaTx(tx, { insumo_id: otro.id, para_grupo: true, ...limites });
			expect((await reglas(tx))[0]).toMatchObject({ grupo_id: grupo, insumo_id: null });

			await guardarGrupoTx(tx, { insumo_id: uno.id, grupo_id: null, nombre: '' });
			expect(await reglas(tx)).toHaveLength(1);
			await guardarGrupoTx(tx, { insumo_id: otro.id, grupo_id: null, nombre: '' });
			expect(await tx.select().from(grupos_reposicion)).toEqual([]);
			expect(await reglas(tx)).toEqual([]);
		}));

	it('exige la misma unidad y un nombre sin repetir', () =>
		conBaseDePrueba(async ({ tx }) => {
			const [uno, otro] = [await crearInsumoDePrueba(tx), await crearInsumoDePrueba(tx)];
			await guardarGrupoTx(tx, { insumo_id: uno.id, grupo_id: null, nombre: 'Franelas' });
			const grupo = await grupoDe(tx, uno.id);
			await expect(
				guardarGrupoTx(tx, { insumo_id: otro.id, grupo_id: grupo, nombre: '' })
			).rejects.toMatchObject({ status: 400 });
			await expect(
				guardarGrupoTx(tx, { insumo_id: otro.id, grupo_id: null, nombre: 'FRANELAS' })
			).rejects.toMatchObject({ status: 400 });
		}));
});

describe('consulta y borrado', () => {
	it('muestra la regla propia y no lee ni borra las de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const insumo = await crearInsumoDePrueba(tx);
				await guardarGrupoTx(tx, { insumo_id: insumo.id, grupo_id: null, nombre: 'Ajeno' });
				await guardarReglaTx(tx, { insumo_id: insumo.id, para_grupo: false, ...limites });
				const [regla] = await reglas(tx);
				return { insumo, regla };
			});
			const insumo = await crearInsumoDePrueba(tx);
			await guardarReglaTx(tx, { insumo_id: insumo.id, para_grupo: false, ...limites });
			expect(await reposicionDeInsumo(tx, insumo.id)).toMatchObject({
				grupo: null,
				reglas: [{ deposito: 'Central', ...limites }],
				companeros: []
			});
			await expect(reposicionDeInsumo(tx, otro.insumo.id)).rejects.toMatchObject({ status: 404 });
			expect(await gruposReposicion(tx)).toEqual([]);
			await eliminarReglaTx(tx, otro.regla.id);
			await comoEmpresa(tx, ajena, empresa, async () => {
				expect(await reglas(tx)).toHaveLength(1);
			});
		}));
});
