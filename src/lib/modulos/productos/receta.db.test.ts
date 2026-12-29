import { expect, it, vi } from 'vitest';
import { crearInsumoDePrueba } from '#lib/server/db/prueba.ts';
import { conDb, crearProductoDePrueba } from '#lib/server/db/prueba-datos.ts';
import { producto_componentes, producto_insumos } from '#lib/server/db/schema/index.ts';
import { getProductoConRecetaService } from './productos.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

it('expande la receta con los insumos de los componentes', () =>
	conDb(async ({ tx }) => {
		const tela = await crearInsumoDePrueba(tx, { costo_unitario: 10 });
		const hilo = await crearInsumoDePrueba(tx, { costo_unitario: 2 });
		const padre = await crearProductoDePrueba(tx);
		const hijo = await crearProductoDePrueba(tx);
		await tx.insert(producto_insumos).values([
			{ producto_id: padre.id, insumo_id: hilo.id, cantidad: 3, orden: 2 },
			{ producto_id: padre.id, insumo_id: tela.id, cantidad: 1.5, orden: 0 },
			{ producto_id: hijo.id, insumo_id: tela.id, cantidad: 2, orden: 0 }
		]);
		await tx
			.insert(producto_componentes)
			.values({ producto_id: padre.id, componente_id: hijo.id, cantidad: 4, orden: 1 });
		const resultado = await getProductoConRecetaService(padre.id);
		expect(resultado.receta.map((l) => [l.insumo_id, l.cantidad, l.costo_unitario])).toEqual([
			[tela.id, 1.5, 10],
			[hilo.id, 3, 2],
			[tela.id, 8, 10]
		]);
		expect(
			resultado.recetaDirecta.map((l) => [l.insumo_id, l.producto_id, l.cantidad, l.orden])
		).toEqual([
			[tela.id, undefined, 1.5, 0],
			[undefined, hijo.id, 4, 1],
			[hilo.id, undefined, 3, 2]
		]);
		expect(resultado.producto.costo_materiales).toBe(101);
	}));
