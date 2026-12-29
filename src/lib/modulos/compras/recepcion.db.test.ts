import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import {
	crearInsumoDePrueba,
	crearProveedorDePrueba,
	type EmpresaDePrueba
} from '#lib/server/db/prueba.ts';
import { comoEmpresa, conDb } from '#lib/server/db/prueba-datos.ts';
import {
	depositos,
	insumo_proveedores,
	insumos,
	movimientos_insumos,
	orden_compra_lineas,
	ordenes_compra,
	recepciones_compra
} from '#lib/server/db/schema/index.ts';
import { obtenerSaldoInsumoTx } from '#lib/modulos/insumos/inventario.server.ts';
import { OrdenSchema, RecepcionCompraSchema } from './compras.schema';
import { cambiarEstadoOrdenCompraTx, guardarOrdenCompraTx } from './ordenes.server';
import { registrarRecepcionTx } from './recepcion.server';

async function preparar(tx: Tx, empresa: EmpresaDePrueba, moneda: 'USD' | 'ARS' = 'USD') {
	const { id: proveedor_id } = await crearProveedorDePrueba(tx);
	const insumo = await crearInsumoDePrueba(tx, { costo_unitario: 1 });
	const ordenId = await guardarOrdenCompraTx(
		tx,
		v.parse(OrdenSchema, {
			proveedor_id,
			fecha: '2026-03-01',
			moneda,
			lineas: [
				{ insumo_id: insumo.id, descripcion: 'Perno', cantidad: 10, precio_unitario: 3 },
				{ descripcion: 'Flete', cantidad: 1, precio_unitario: 5 }
			]
		}),
		{ usuarioId: empresa.usuario.id, veImportes: true }
	);
	const lineas = await tx
		.select()
		.from(orden_compra_lineas)
		.where(eq(orden_compra_lineas.orden_compra_id, ordenId))
		.orderBy(orden_compra_lineas.posicion);
	const [perno, flete] = lineas.map((linea) => linea.id);
	const recibir = (cantidades: [number, number][], extra: Record<string, unknown> = {}) =>
		registrarRecepcionTx(
			tx,
			v.parse(RecepcionCompraSchema, {
				orden_id: ordenId,
				fecha: '2026-03-05',
				recibio_id: empresa.empleado.id,
				lineas: cantidades.map(([linea_id, cantidad]) => ({ linea_id, cantidad })),
				...extra
			}),
			empresa.usuario.id
		);
	const estado = async () =>
		(
			await tx
				.select({ estado: ordenes_compra.estado })
				.from(ordenes_compra)
				.where(eq(ordenes_compra.id, ordenId))
		)[0].estado;
	return { proveedor_id, insumo, ordenId, perno, flete, recibir, estado };
}

describe('recepción de compras', () => {
	it('ingresa stock en el depósito elegido y pasa de parcial a recibida', () =>
		conDb(async ({ tx, empresa }) => {
			const { insumo, proveedor_id, perno, flete, recibir, estado } = await preparar(tx, empresa);
			const [norte] = await tx
				.insert(depositos)
				.values({ codigo: 'NOR', nombre: 'Norte' })
				.returning();

			await recibir([[perno, 4]], { deposito_id: norte.id });
			expect(await estado()).toBe('parcial');
			expect(await obtenerSaldoInsumoTx(tx, insumo.id, norte.id)).toBe(4);
			expect(await obtenerSaldoInsumoTx(tx, insumo.id, empresa.deposito.id)).toBe(0);
			await recibir([
				[perno, 6],
				[flete, 1]
			]);
			expect(await estado()).toBe('recibida');
			expect(await obtenerSaldoInsumoTx(tx, insumo.id)).toBe(10);
			expect(await tx.select().from(movimientos_insumos)).toHaveLength(2);
			const [habitual] = await tx
				.select()
				.from(insumo_proveedores)
				.where(eq(insumo_proveedores.insumo_id, insumo.id));
			expect(habitual).toMatchObject({ proveedor_id, ultimo_precio: 3, moneda: 'USD' });
			await expect(recibir([[perno, 1]])).rejects.toMatchObject({ status: 400 });
		}));

	it('actualiza el costo en dólares y exige el tipo de cambio para órdenes en pesos', () =>
		conDb(async ({ tx, empresa }) => {
			const { insumo, perno, recibir } = await preparar(tx, empresa, 'ARS');
			await expect(recibir([[perno, 1]], { actualizar_costos: true })).rejects.toMatchObject({
				status: 400
			});
			await recibir([[perno, 1]], { actualizar_costos: true, tipo_cambio: 1000 });
			const [actual] = await tx.select().from(insumos).where(eq(insumos.id, insumo.id));
			expect(actual.costo_unitario).toBeCloseTo(0.003, 6);
		}));

	it('con mercadería recibida no se cancela pero sí se cierra', () =>
		conDb(async ({ tx, empresa }) => {
			const { ordenId, perno, recibir, estado } = await preparar(tx, empresa);
			await recibir([[perno, 1]]);
			await expect(cambiarEstadoOrdenCompraTx(tx, ordenId, 'cancelar')).rejects.toMatchObject({
				status: 400
			});
			await cambiarEstadoOrdenCompraTx(tx, ordenId, 'cerrar');
			expect(await estado()).toBe('recibida');
		}));

	it('rechaza recepciones vacías, renglones de otra orden y datos ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const propia = await preparar(tx, empresa);
			const otra = await preparar(tx, empresa);
			const deOtraEmpresa = await comoEmpresa(tx, ajena, empresa, () => preparar(tx, ajena));
			const rechaza = (promesa: Promise<void>, status = 400) =>
				expect(promesa).rejects.toMatchObject({ status });

			await rechaza(propia.recibir([[propia.perno, 0]]));
			await rechaza(propia.recibir([[propia.perno, 1]], { recibio_id: ajena.empleado.id }));
			await rechaza(propia.recibir([[propia.perno, 1]], { deposito_id: ajena.deposito.id }));
			await rechaza(propia.recibir([[propia.perno, 1]], { orden_id: deOtraEmpresa.ordenId }), 404);
			await rechaza(propia.recibir([[otra.perno, 1]]));
			await rechaza(propia.recibir([[deOtraEmpresa.perno, 1]]));
			expect(await tx.select().from(movimientos_insumos)).toEqual([]);
		}));

	it('una orden cancelada no recibe mercadería', () =>
		conDb(async ({ tx, empresa }) => {
			const { ordenId, perno, recibir } = await preparar(tx, empresa);
			await cambiarEstadoOrdenCompraTx(tx, ordenId, 'cancelar');
			await expect(recibir([[perno, 1]])).rejects.toMatchObject({ status: 400 });
			expect(await tx.select().from(recepciones_compra)).toEqual([]);
		}));
});
