import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { crearInsumoDePrueba, crearProveedorDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, conDb } from '#lib/server/db/prueba-datos.ts';
import { orden_compra_lineas, ordenes_compra } from '#lib/server/db/schema/index.ts';
import { OrdenSchema } from './compras.schema';
import {
	cambiarEstadoOrdenCompraTx,
	eliminarOrdenCompraTx,
	guardarOrdenCompraTx
} from './ordenes.server';

const datos = (proveedor_id: number, extra: Record<string, unknown> = {}) =>
	v.parse(OrdenSchema, {
		proveedor_id,
		fecha: '2026-03-01',
		moneda: 'USD',
		lineas: [{ descripcion: 'Chapa', cantidad: 4, precio_unitario: 2.5 }],
		...extra
	});

const leer = async (tx: Tx, id: number) => {
	const [orden] = await tx.select().from(ordenes_compra).where(eq(ordenes_compra.id, id));
	const lineas = await tx
		.select()
		.from(orden_compra_lineas)
		.where(eq(orden_compra_lineas.orden_compra_id, id));
	return { ...orden, lineas };
};

describe('guardar órdenes de compra', () => {
	it('numera correlativo, suma el total y reemplaza los renglones al editar', () =>
		conDb(async ({ tx, empresa }) => {
			const { id: proveedor } = await crearProveedorDePrueba(tx);
			const opciones = { usuarioId: empresa.usuario.id, veImportes: true };
			const primera = await guardarOrdenCompraTx(tx, datos(proveedor), opciones);
			const segunda = await guardarOrdenCompraTx(tx, datos(proveedor), opciones);
			expect(await leer(tx, primera)).toMatchObject({ numero: 1, estado: 'borrador', total: 10 });
			expect((await leer(tx, segunda)).numero).toBe(2);

			await guardarOrdenCompraTx(
				tx,
				datos(proveedor, {
					id: primera,
					lineas: [{ descripcion: 'Caño', cantidad: 3, precio_unitario: 1 }]
				}),
				opciones
			);
			const editada = await leer(tx, primera);
			expect(editada).toMatchObject({ numero: 1, total: 3 });
			expect(editada.lineas.map((l) => l.descripcion)).toEqual(['Caño']);
		}));

	it('sin permiso de importes conserva el precio anterior y toma el costo del insumo', () =>
		conDb(async ({ tx, empresa }) => {
			const { id: proveedor } = await crearProveedorDePrueba(tx);
			const insumo = await crearInsumoDePrueba(tx, { costo_unitario: 11, flete_porcentaje: 10 });
			const usuarioId = empresa.usuario.id;
			const id = await guardarOrdenCompraTx(tx, datos(proveedor), {
				usuarioId,
				veImportes: true
			});
			const [linea] = (await leer(tx, id)).lineas;
			await guardarOrdenCompraTx(
				tx,
				datos(proveedor, {
					id,
					lineas: [
						{ id: linea.id, descripcion: 'Chapa', cantidad: 2, precio_unitario: 99 },
						{ insumo_id: insumo.id, descripcion: 'Perno', cantidad: 1, precio_unitario: 99 }
					]
				}),
				{ usuarioId, veImportes: false }
			);
			const { lineas, total } = await leer(tx, id);
			expect(lineas.map((l) => l.precio_unitario).sort()).toEqual([10, 2.5]);
			expect(total).toBe(15);
		}));

	it('rechaza proveedor, insumo, responsable, depósito y orden de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { id: proveedor } = await crearProveedorDePrueba(tx);
			const otra = await comoEmpresa(tx, ajena, empresa, async () => {
				const proveedorAjeno = await crearProveedorDePrueba(tx);
				const insumo = await crearInsumoDePrueba(tx);
				const orden = await guardarOrdenCompraTx(tx, datos(proveedorAjeno.id), {
					usuarioId: ajena.usuario.id,
					veImportes: true
				});
				return { proveedor: proveedorAjeno.id, insumo: insumo.id, orden };
			});
			const guardar = (extra: Record<string, unknown>) =>
				guardarOrdenCompraTx(tx, datos(proveedor, extra), {
					usuarioId: empresa.usuario.id,
					veImportes: true
				});

			await expect(guardar({ proveedor_id: otra.proveedor })).rejects.toMatchObject({
				status: 404
			});
			await expect(guardar({ responsable_id: ajena.empleado.id })).rejects.toMatchObject({
				status: 404
			});
			await expect(guardar({ deposito_id: ajena.deposito.id })).rejects.toMatchObject({
				status: 400
			});
			await expect(
				guardar({ lineas: [{ insumo_id: otra.insumo, descripcion: 'X', cantidad: 1 }] })
			).rejects.toMatchObject({ status: 400 });
			await expect(guardar({ id: otra.orden })).rejects.toMatchObject({ status: 404 });
			await expect(cambiarEstadoOrdenCompraTx(tx, otra.orden, 'enviar')).rejects.toMatchObject({
				status: 404
			});
			await expect(eliminarOrdenCompraTx(tx, otra.orden)).rejects.toMatchObject({ status: 400 });
		}));
});

describe('estados de una orden de compra', () => {
	it('sigue el ciclo enviar, cancelar y reabrir, y solo borra borradores', () =>
		conDb(async ({ tx, empresa }) => {
			const { id: proveedor } = await crearProveedorDePrueba(tx);
			const id = await guardarOrdenCompraTx(tx, datos(proveedor), {
				usuarioId: empresa.usuario.id,
				veImportes: true
			});
			const accion = (a: 'enviar' | 'cancelar' | 'reabrir' | 'cerrar') =>
				cambiarEstadoOrdenCompraTx(tx, id, a);
			const rechaza = (promesa: Promise<void>) =>
				expect(promesa).rejects.toMatchObject({ status: 400 });

			await rechaza(accion('cerrar'));
			await rechaza(accion('reabrir'));
			await accion('enviar');
			expect((await leer(tx, id)).enviada_at).toBeInstanceOf(Date);
			await rechaza(accion('enviar'));
			await rechaza(eliminarOrdenCompraTx(tx, id));
			await accion('cancelar');
			await rechaza(
				guardarOrdenCompraTx(tx, datos(proveedor, { id }), {
					usuarioId: empresa.usuario.id,
					veImportes: true
				}).then(() => {})
			);
			await accion('reabrir');
			expect(await leer(tx, id)).toMatchObject({ estado: 'borrador', enviada_at: null });
			await eliminarOrdenCompraTx(tx, id);
			expect((await leer(tx, id)).lineas).toEqual([]);
		}));
});
