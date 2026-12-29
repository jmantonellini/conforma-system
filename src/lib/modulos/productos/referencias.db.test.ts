import { describe, expect, it } from 'vitest';
import { conBaseDePrueba, crearInsumoDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, crearProductoDePrueba } from '#lib/server/db/prueba-datos.ts';
import { categorias_productos } from '#lib/server/db/schema/index.ts';
import { exigirClasificacionTx } from './productos.server';
import { exigirComponentesTx } from './receta.server';

describe('referencias de productos', () => {
	it('rechaza componentes de receta de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const producto = await crearProductoDePrueba(tx);
			const ajenos = await comoEmpresa(tx, ajena, empresa, async () => ({
				insumo: await crearInsumoDePrueba(tx),
				producto: await crearProductoDePrueba(tx)
			}));

			await expect(
				exigirComponentesTx(tx, [
					{ insumo_id: insumo.id, cantidad: 1 },
					{ producto_id: producto.id, cantidad: 1 }
				])
			).resolves.toBeUndefined();
			for (const linea of [{ insumo_id: ajenos.insumo.id }, { producto_id: ajenos.producto.id }]) {
				await expect(exigirComponentesTx(tx, [{ ...linea, cantidad: 1 }])).rejects.toMatchObject({
					status: 404
				});
			}
		}));

	it('rechaza una categoría de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const [otra] = await comoEmpresa(tx, ajena, empresa, () =>
				tx.insert(categorias_productos).values({ nombre: 'Ajena', slug: 'ajena' }).returning()
			);
			await expect(exigirClasificacionTx(tx, { categoria_id: otra.id })).rejects.toMatchObject({
				status: 404
			});
		}));
});
