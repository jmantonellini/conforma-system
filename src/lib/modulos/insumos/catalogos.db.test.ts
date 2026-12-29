import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
	conBaseDePrueba,
	crearInsumoDePrueba,
	crearProveedorDePrueba
} from '#lib/server/db/prueba.ts';
import { comoEmpresa } from '#lib/server/db/prueba-datos.ts';
import { categorias_insumos } from '#lib/server/db/schema/index.ts';
import { proveedoresActivos, resolverCatalogos, tiposInsumo } from './catalogos.server';
import { resolverFilas } from './importar.server';
import { ImportarInsumosSchema } from './insumos.schema';

describe('catálogos de insumos', () => {
	it('crea lo que falta una sola vez', () =>
		conBaseDePrueba(async ({ tx }) => {
			const primero = await resolverCatalogos(tx, 'Telas técnicas', 'Metro');
			expect(await resolverCatalogos(tx, 'telas_tecnicas', 'metro')).toEqual(primero);
			expect(await tiposInsumo(tx)).toEqual([{ id: primero.tipo_id, nombre: 'Telas técnicas' }]);
		}));

	it('al importar no reutiliza catálogos ni proveedores de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const [categoria] = await tx
					.insert(categorias_insumos)
					.values({ nombre: 'Telas' })
					.returning();
				return { categoria, proveedor: await crearProveedorDePrueba(tx) };
			});
			const [fila] = await resolverFilas(
				tx,
				v.parse(ImportarInsumosSchema, [
					{
						codigo: 'A-1',
						nombre: 'Lona',
						tipo: 'material',
						unidad: 'metro',
						costo_unitario: 1,
						categoria: 'Telas',
						proveedor: 'Textil',
						proveedor_id: otro.proveedor.id,
						categoria_id: otro.categoria.id
					}
				])
			);
			expect(fila.categoria_id).not.toBe(otro.categoria.id);
			expect(fila.proveedor_id).not.toBe(otro.proveedor.id);
			expect(await proveedoresActivos(tx)).toEqual([{ id: fila.proveedor_id, nombre: 'Textil' }]);
			expect((await crearInsumoDePrueba(tx)).id).toBeGreaterThan(0);
		}));
});
