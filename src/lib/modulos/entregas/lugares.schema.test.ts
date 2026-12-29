import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { LugarSchema } from './lugares.schema';

const base = { nombre: ' Banco Centro ', contacto_id: 1, deposito_id: 2 };

describe('LugarSchema', () => {
	it('normaliza textos, coordenadas y supervisores repetidos', () => {
		const datos = v.parse(LugarSchema, {
			...base,
			direccion: '  ',
			coordenadas: '-31.42, -64.18',
			responsables: [3, 3, 4]
		});
		expect(datos).toMatchObject({
			nombre: 'Banco Centro',
			direccion: null,
			localidad: null,
			coordenadas: { latitud: -31.42, longitud: -64.18 },
			responsables: [3, 4],
			activo: true
		});
	});

	it('las coordenadas son opcionales', () => {
		expect(v.parse(LugarSchema, base).coordenadas).toBeNull();
	});

	it.each([
		[{ nombre: ' ' }, 'Indicá el nombre del lugar'],
		[{ contacto_id: 0 }, 'Elegí el cliente'],
		[{ deposito_id: Number.NaN }, 'Elegí el depósito que lo abastece'],
		[{ coordenadas: 'Colón 100' }, 'Pegá las coordenadas']
	])('rechaza %o', (cambio, mensaje) => {
		const resultado = v.safeParse(LugarSchema, { ...base, ...cambio });
		expect(resultado.success).toBe(false);
		expect(resultado.issues?.[0].message).toContain(mensaje);
	});
});
