import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { expect, it } from 'vitest';
import { conBaseDePrueba, crearInsumoDePrueba } from '#lib/server/db/prueba.ts';
import { insumos } from '#lib/server/db/schema/index.ts';
import { hayInsumosConCodigo, importarInsumosTx } from './importar.server';
import { ImportarInsumosSchema } from './insumos.schema';

const filas = (codigo: string, extra: object = {}) =>
	v.parse(ImportarInsumosSchema, [
		{ codigo, nombre: 'Caño', tipo: 'material', unidad: 'metro', costo_unitario: 200, ...extra }
	]);

it('importar sin columnas de flete ni activo conserva las del insumo', () =>
	conBaseDePrueba(async ({ tx }) => {
		const actual = await crearInsumoDePrueba(tx, {
			costo_unitario: 110,
			flete_porcentaje: 10,
			activo: false
		});
		const leer = async (codigo: string) =>
			(await tx.select().from(insumos).where(eq(insumos.codigo, codigo)))[0];

		await importarInsumosTx(tx, filas(actual.codigo));
		expect(await leer(actual.codigo)).toMatchObject({
			nombre: 'Caño',
			costo_unitario: 220,
			flete_porcentaje: 10,
			activo: false
		});

		await importarInsumosTx(tx, filas(actual.codigo, { flete_porcentaje: 0, activo: true }));
		expect(await leer(actual.codigo)).toMatchObject({
			costo_unitario: 200,
			flete_porcentaje: 0,
			activo: true
		});

		await importarInsumosTx(tx, filas('NUEVO-1'));
		expect(await leer('NUEVO-1')).toMatchObject({
			costo_unitario: 200,
			flete_porcentaje: 0,
			activo: true
		});
	}));

it('detecta si la importación pisa insumos propios', () =>
	conBaseDePrueba(async ({ tx }) => {
		const actual = await crearInsumoDePrueba(tx);
		expect(await hayInsumosConCodigo(['OTRO', actual.codigo], tx)).toBe(true);
		expect(await hayInsumosConCodigo(['OTRO'], tx)).toBe(false);
	}));
