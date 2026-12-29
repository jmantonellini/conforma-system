import { describe, expect, it } from 'vitest';
import { conBaseDePrueba, crearInsumoDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa } from '#lib/server/db/prueba-datos.ts';
import { eliminarPlantilla, guardarPlantilla, listarPlantillas } from './plantillas.server';

describe('plantillas de insumos', () => {
	it('guarda, oculta costos sin permiso de importes y elimina', () =>
		conBaseDePrueba(async ({ tx }) => {
			const insumo = await crearInsumoDePrueba(tx, { costo_unitario: 30 });
			const datos = { nombre: 'Base', items: [{ insumo_id: insumo.id, cantidad: 2 }] };
			const id = await guardarPlantilla(tx, datos);

			await expect(guardarPlantilla(tx, datos)).rejects.toMatchObject({ status: 409 });
			await guardarPlantilla(tx, { ...datos, id, descripcion: 'Nueva' });

			const [plantilla] = await listarPlantillas(tx, true);
			expect(plantilla).toMatchObject({
				descripcion: 'Nueva',
				items: [{ id: insumo.id, cantidad: 2, costo_unitario: 30 }]
			});
			expect((await listarPlantillas(tx, false))[0].items[0].costo_unitario).toBeNull();

			await eliminarPlantilla(tx, id);
			expect(await listarPlantillas(tx, true)).toEqual([]);
		}));

	it('rechaza insumos y plantillas de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const propio = await crearInsumoDePrueba(tx);
			const items = [{ insumo_id: propio.id, cantidad: 1 }];
			const extrana = await comoEmpresa(tx, ajena, empresa, async () => {
				const insumo = await crearInsumoDePrueba(tx);
				const id = await guardarPlantilla(tx, {
					nombre: 'Ajena',
					items: [{ insumo_id: insumo.id, cantidad: 1 }]
				});
				return { id, insumo };
			});

			await expect(
				guardarPlantilla(tx, {
					nombre: 'Base',
					items: [{ insumo_id: extrana.insumo.id, cantidad: 1 }]
				})
			).rejects.toMatchObject({ status: 400 });
			await expect(
				guardarPlantilla(tx, { id: extrana.id, nombre: 'Robada', items })
			).rejects.toMatchObject({ status: 404 });
			await eliminarPlantilla(tx, extrana.id);

			expect(await listarPlantillas(tx, true)).toEqual([]);
			await comoEmpresa(tx, ajena, empresa, async () => {
				expect(await listarPlantillas(tx, true)).toHaveLength(1);
			});
		}));
});
