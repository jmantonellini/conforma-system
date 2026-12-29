import { describe, expect, it } from 'vitest';
import { conBaseDePrueba, crearInsumoDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, crearProductoDePrueba } from '#lib/server/db/prueba-datos.ts';
import { categorias_productos, producto_insumos } from '#lib/server/db/schema/index.ts';
import { exigirClasificacionTx } from './productos.server';
import { exigirComponentesTx, sincronizarRecetaProducto } from './receta.server';

describe('referencias de productos', () => {
	it('guarda la receta de un producto nuevo en el orden cargado', () =>
		conBaseDePrueba(async ({ tx }) => {
			const primero = await crearInsumoDePrueba(tx);
			const segundo = await crearInsumoDePrueba(tx);
			const producto = await crearProductoDePrueba(tx);

			await sincronizarRecetaProducto({
				tx,
				productoId: producto.id,
				receta: [
					{ insumo_id: segundo.id, cantidad: 2 },
					{ insumo_id: primero.id, cantidad: 1 }
				]
			});

			const filas = await tx
				.select({ insumo_id: producto_insumos.insumo_id, orden: producto_insumos.orden })
				.from(producto_insumos)
				.orderBy(producto_insumos.orden);
			expect(filas).toEqual([
				{ insumo_id: segundo.id, orden: 0 },
				{ insumo_id: primero.id, orden: 1 }
			]);
		}));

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
