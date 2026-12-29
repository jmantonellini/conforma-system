import { describe, expect, it } from 'vitest';
import { crearInsumoDePrueba, crearProveedorDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, conDb } from '#lib/server/db/prueba-datos.ts';
import { ordenes_compra } from '#lib/server/db/schema/index.ts';
import { insumosCompra, ordenesDeProveedor, proveedoresCompra } from './consultas.server';

describe('consultas de compras', () => {
	it('no muestra datos de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const proveedor = await crearProveedorDePrueba(tx);
				await crearInsumoDePrueba(tx);
				await tx.insert(ordenes_compra).values({ numero: 1, proveedor_id: proveedor.id });
				return proveedor;
			});
			const propio = await crearProveedorDePrueba(tx);
			const insumo = await crearInsumoDePrueba(tx, { costo_unitario: 10 });
			await tx.insert(ordenes_compra).values({ numero: 7, proveedor_id: propio.id });

			const proveedores = await proveedoresCompra({ busqueda: '', incluir: otro.id }, tx);
			expect(proveedores.map((fila) => fila.id)).toEqual([propio.id]);
			expect(await ordenesDeProveedor({ proveedor_id: otro.id }, tx)).toEqual([]);
			expect(await ordenesDeProveedor({ proveedor_id: propio.id }, tx)).toHaveLength(1);
			const sinImportes = await insumosCompra({ busqueda: insumo.codigo }, false, tx);
			expect(sinImportes).toMatchObject([{ id: insumo.id, costo_base: 0, ultimo_precio: null }]);
		}));
});
