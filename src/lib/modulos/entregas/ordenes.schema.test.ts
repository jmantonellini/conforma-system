import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { EntregarSchema, OrdenEntregaSchema, PrepararSchema } from './ordenes.schema';

const valida = (esquema: v.GenericSchema, datos: unknown) => v.safeParse(esquema, datos).success;

describe('esquemas de entregas', () => {
	it('pide lugar, renglones y cantidades positivas', () => {
		const orden = { lugar_id: 1, lineas: [{ insumo_id: 1, cantidad: 0.5 }] };
		expect(valida(OrdenEntregaSchema, orden)).toBe(true);
		expect(valida(OrdenEntregaSchema, { ...orden, lugar_id: 0 })).toBe(false);
		expect(valida(OrdenEntregaSchema, { ...orden, lineas: [] })).toBe(false);
		expect(valida(OrdenEntregaSchema, { ...orden, lineas: [{ insumo_id: 1, cantidad: 0 }] })).toBe(
			false
		);
	});

	it('admite preparar cero, pero no negativos ni renglones repetidos', () => {
		const lineas = (...cantidades: number[]) => ({
			id: 1,
			lineas: cantidades.map((cantidad) => ({ linea_id: 1, cantidad }))
		});
		expect(valida(PrepararSchema, lineas(0))).toBe(true);
		expect(valida(PrepararSchema, lineas(-1))).toBe(false);
		expect(valida(PrepararSchema, lineas(1, 1))).toBe(false);
	});

	it('no se entrega sin decir quién recibió', () => {
		expect(valida(EntregarSchema, { id: 1, recibio: '  ', lineas: [] })).toBe(false);
	});
});
