import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { crearInsumoDePrueba, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, conDb, crearProductoDePrueba } from '#lib/server/db/prueba-datos.ts';
import {
	lotes_consumo,
	movimientos_insumos,
	ordenes_fabricacion,
	producto_insumos
} from '#lib/server/db/schema/index.ts';
import { pendientesRecetaTx, registrarLoteConsumoTx } from './consumo.server';
import { obtenerSaldoInsumoTx, registrarMovimientoInsumoTx } from './inventario.server';

const conStock = async (tx: Tx, empresa: EmpresaDePrueba, cantidad: number) => {
	const insumo = await crearInsumoDePrueba(tx);
	await registrarMovimientoInsumoTx(tx, {
		insumo_id: insumo.id,
		tipo: 'ingreso',
		cantidad,
		empleado_id: empresa.empleado.id,
		usuario_id: empresa.usuario.id,
		motivo: 'Prueba'
	});
	return insumo;
};

const lote = (
	empresa: EmpresaDePrueba,
	items: { insumo_id: number; cantidad: number }[],
	extra: { empleado_id?: number; orden_fabricacion_id?: number } = {}
) => ({
	empleado_id: empresa.empleado.id,
	motivo: 'Armado',
	usuarioId: empresa.usuario.id,
	items,
	...extra
});

describe('lote de consumo', () => {
	it('agrupa el insumo repetido y descuenta del depósito', () =>
		conDb(async ({ tx, empresa }) => {
			const insumo = await conStock(tx, empresa, 10);
			const item = { insumo_id: insumo.id, cantidad: 3 };
			const resultado = await registrarLoteConsumoTx(tx, lote(empresa, [item, item]));
			expect(resultado.cantidad).toBe(1);
			expect(await obtenerSaldoInsumoTx(tx, insumo.id)).toBe(4);
			expect(await tx.select().from(movimientos_insumos)).toContainEqual(
				expect.objectContaining({ tipo: 'consumo', cantidad: 6, lote_id: resultado.loteId })
			);
			await expect(
				registrarLoteConsumoTx(tx, lote(empresa, [{ insumo_id: insumo.id, cantidad: 5 }]))
			).rejects.toMatchObject({ status: 400 });
		}));

	it('rechaza empleado, orden e insumo de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const otra = await comoEmpresa(tx, ajena, empresa, async () => {
				const insumo = await conStock(tx, ajena, 1);
				const [orden] = await tx
					.insert(ordenes_fabricacion)
					.values({ nombre_trabajo: 'Ajena' })
					.returning();
				return { insumo: insumo.id, orden: orden.id };
			});
			const insumo = await conStock(tx, empresa, 1);
			const items = [{ insumo_id: insumo.id, cantidad: 1 }];

			await expect(
				registrarLoteConsumoTx(tx, lote(empresa, items, { empleado_id: ajena.empleado.id }))
			).rejects.toMatchObject({ status: 400 });
			await expect(
				registrarLoteConsumoTx(tx, lote(empresa, items, { orden_fabricacion_id: otra.orden }))
			).rejects.toMatchObject({ status: 404 });
			expect(await tx.select().from(lotes_consumo)).toEqual([]);
			await expect(
				registrarLoteConsumoTx(tx, lote(empresa, [{ insumo_id: otra.insumo, cantidad: 1 }]))
			).rejects.toMatchObject({ status: 404 });
		}));
});

describe('pendientes de la receta', () => {
	it('descuenta lo consumido y no lee órdenes de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const crearOrden = async (insumo_id: number) => {
				const producto = await crearProductoDePrueba(tx);
				await tx
					.insert(producto_insumos)
					.values({ producto_id: producto.id, insumo_id, cantidad: 5 });
				const [orden] = await tx
					.insert(ordenes_fabricacion)
					.values({
						nombre_trabajo: 'Stock',
						cantidad_total: 1,
						es_para_stock: true,
						producto_id: producto.id
					})
					.returning();
				return orden.id;
			};
			const otra = await comoEmpresa(tx, ajena, empresa, async () =>
				crearOrden((await conStock(tx, ajena, 1)).id)
			);
			const insumo = await conStock(tx, empresa, 10);
			const orden = await crearOrden(insumo.id);
			await registrarLoteConsumoTx(
				tx,
				lote(empresa, [{ insumo_id: insumo.id, cantidad: 2 }], { orden_fabricacion_id: orden })
			);
			expect(await pendientesRecetaTx(tx, orden)).toMatchObject([
				{ insumo_id: insumo.id, requerido: 5, consumido: 2, pendiente: 3, stock: 8 }
			]);
			expect(await pendientesRecetaTx(tx, otra)).toEqual([]);
		}));
});
