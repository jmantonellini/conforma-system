import * as v from 'valibot';
import { expect, it } from 'vitest';
import { SedeSchema } from './sedes.schema';

const valida = (datos: object) => v.safeParse(SedeSchema, { nombre: 'Córdoba', ...datos }).success;

it('la sede necesita nombre y un punto de venta posible, si lo tiene', () => {
	expect(v.parse(SedeSchema, { nombre: ' Córdoba ', direccion: ' ' })).toEqual({
		nombre: 'Córdoba',
		direccion: null,
		punto_venta: null,
		activo: true
	});
	expect(valida({ punto_venta: 6 })).toBe(true);
	for (const punto_venta of [0, 1.5, 99999, NaN]) expect(valida({ punto_venta })).toBe(false);
	expect(valida({ nombre: ' ' })).toBe(false);
});
