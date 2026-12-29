import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { describe, expect, it, vi } from 'vitest';
import {
	conBaseDePrueba,
	crearInsumoDePrueba,
	crearProveedorDePrueba
} from '#lib/server/db/prueba.ts';
import { comoEmpresa, conDb } from '#lib/server/db/prueba-datos.ts';
import { insumo_presentaciones, insumos } from '#lib/server/db/schema/index.ts';
import { tiposInsumo, unidadesInsumo } from './catalogos.server';
import { InsumoSchema, InsumoSchemaUpdate } from './insumos.schema';
import {
	actualizarInsumoTx,
	crearInsumoTx,
	desactivarInsumo,
	insumoPorId,
	movimientosInsumos
} from './insumos.server';
import { registrarLoteIngresoTx } from './ingreso.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

const base = { codigo: 'A-1', nombre: 'Lona', tipo: 'material', unidad: 'metro' };

describe('alta y cambios de insumos', () => {
	it('rechaza tipos y unidades inexistentes o ajenos sin crear catálogos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, () => crearInsumoDePrueba(tx));
			const propio = await crearInsumoDePrueba(tx);
			const antes = [await tiposInsumo(tx), await unidadesInsumo(tx)];
			const crear = (cambios: object) =>
				tx.transaction((sp) =>
					crearInsumoTx(sp, v.parse(InsumoSchema, { ...base, ...cambios }), true)
				);
			await expect(crear({ tipo: String(otro.tipo_id) })).rejects.toMatchObject({ status: 404 });
			await expect(crear({ unidad: String(otro.unidad_id) })).rejects.toMatchObject({
				status: 404
			});
			await expect(crear({ tipo: '0' })).rejects.toMatchObject({ status: 400 });
			await expect(crear({ unidad: '1.5' })).rejects.toMatchObject({ status: 400 });
			await expect(
				tx.transaction((sp) =>
					actualizarInsumoTx(
						sp,
						v.parse(InsumoSchemaUpdate, { ...base, tipo: '999999', id: String(propio.id) }),
						true
					)
				)
			).rejects.toMatchObject({ status: 404 });
			await expect(crear({ codigo: propio.codigo })).rejects.toThrow();
			expect([await tiposInsumo(tx), await unidadesInsumo(tx)]).toEqual(antes);
		}));

	it('copia las presentaciones y solo carga importes con permiso', () =>
		conDb(async ({ tx }) => {
			const origen = await crearInsumoDePrueba(tx);
			await tx.insert(insumo_presentaciones).values([
				{ insumo_id: origen.id, nombre: 'Rollo', factor: 50 },
				{ insumo_id: origen.id, nombre: 'Vieja', factor: 2, activo: false }
			]);
			const datos = { ...base, costo_unitario: 100, flete_porcentaje: 10 };
			const creado = await crearInsumoTx(
				tx,
				v.parse(InsumoSchema, { ...datos, copiar_de: String(origen.id) }),
				true
			);
			expect(creado).toMatchObject({ costo_unitario: 110, flete_porcentaje: 10 });
			expect(
				await tx
					.select({ nombre: insumo_presentaciones.nombre })
					.from(insumo_presentaciones)
					.where(eq(insumo_presentaciones.insumo_id, creado.id))
			).toEqual([{ nombre: 'Rollo' }]);

			const cambiado = await actualizarInsumoTx(
				tx,
				v.parse(InsumoSchemaUpdate, { ...datos, costo_unitario: 999, id: String(creado.id) }),
				false
			);
			expect(cambiado).toMatchObject({ costo_unitario: 110, flete_porcentaje: 10 });
			await desactivarInsumo(tx, creado.id);
			expect(await insumoPorId(tx, creado.id, false)).toMatchObject({
				activo: false,
				costo_unitario: null,
				stock: 0,
				usos: []
			});
		}));

	it('rechaza referencias de otra empresa y no toca sus insumos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const insumo = await crearInsumoDePrueba(tx);
				await tx
					.insert(insumo_presentaciones)
					.values({ insumo_id: insumo.id, nombre: 'Rollo', factor: 50 });
				return { insumo, proveedor: await crearProveedorDePrueba(tx) };
			});
			await expect(
				crearInsumoTx(
					tx,
					v.parse(InsumoSchema, { ...base, proveedor_id: String(otro.proveedor.id) }),
					true
				)
			).rejects.toMatchObject({ status: 404 });
			const copia = await crearInsumoTx(
				tx,
				v.parse(InsumoSchema, { ...base, copiar_de: String(otro.insumo.id) }),
				true
			);
			expect(
				await tx
					.select()
					.from(insumo_presentaciones)
					.where(eq(insumo_presentaciones.insumo_id, copia.id))
			).toEqual([]);
			await expect(insumoPorId(tx, otro.insumo.id, true)).rejects.toMatchObject({ status: 404 });
			await desactivarInsumo(tx, otro.insumo.id);
			const [intacto] = await comoEmpresa(tx, ajena, empresa, async () =>
				tx.select().from(insumos).where(eq(insumos.id, otro.insumo.id))
			);
			expect(intacto.activo).toBe(true);
		}));
});

describe('ingreso por lote', () => {
	const ingreso = (empleado_id: number, usuarioId: number) => ({
		empleado_id,
		usuarioId,
		motivo: 'Remito 1'
	});

	it('agrupa por insumo y convierte las presentaciones', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const [rollo] = await tx
				.insert(insumo_presentaciones)
				.values({ insumo_id: insumo.id, nombre: 'Rollo', factor: 50 })
				.returning();
			const resultado = await registrarLoteIngresoTx(tx, {
				...ingreso(empresa.empleado.id, empresa.usuario.id),
				items: [
					{ insumo_id: insumo.id, presentacion_id: rollo.id, cantidad: 2 },
					{ insumo_id: insumo.id, cantidad: 3 }
				]
			});
			expect(resultado).toEqual({ cantidad: 1 });
			expect(await movimientosInsumos(tx, { insumo_id: insumo.id })).toMatchObject([
				{ tipo: 'ingreso', cantidad: 103 }
			]);
		}));

	it('rechaza insumos, presentaciones y empleados de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const insumo = await crearInsumoDePrueba(tx);
				const [rollo] = await tx
					.insert(insumo_presentaciones)
					.values({ insumo_id: insumo.id, nombre: 'Rollo', factor: 50 })
					.returning();
				return { insumo, rollo };
			});
			const propio = await crearInsumoDePrueba(tx);
			const datos = ingreso(empresa.empleado.id, empresa.usuario.id);
			await expect(
				registrarLoteIngresoTx(tx, {
					...datos,
					items: [{ insumo_id: propio.id, presentacion_id: otro.rollo.id, cantidad: 1 }]
				})
			).rejects.toMatchObject({ status: 400 });
			await expect(
				registrarLoteIngresoTx(tx, {
					...datos,
					items: [{ insumo_id: otro.insumo.id, cantidad: 1 }]
				})
			).rejects.toMatchObject({ status: 404 });
			await expect(
				registrarLoteIngresoTx(tx, {
					...datos,
					empleado_id: ajena.empleado.id,
					items: [{ insumo_id: propio.id, cantidad: 1 }]
				})
			).rejects.toMatchObject({ status: 400 });
		}));
});
