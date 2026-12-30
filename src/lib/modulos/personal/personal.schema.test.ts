import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { fechaInput, sumarDias } from '#lib/utils/fechas.ts';
import { BajaSchema, EmpleadoPersonalSchema } from './personal.schema';

const valido = (cambios: object) =>
	v.safeParse(EmpleadoPersonalSchema, { nombre: 'Ana', apellido: 'Paz', ...cambios });

describe('datos del empleado', () => {
	it('con nombre y apellido alcanza, y lo vacío queda en null', () => {
		const { output, success } = valido({
			nombre: ' Ana ',
			legajo: ' ',
			email: '',
			fecha_ingreso: ''
		});
		expect(success).toBe(true);
		expect(output).toMatchObject({
			nombre: 'Ana',
			legajo: null,
			email: null,
			fecha_ingreso: null,
			jefe_id: null,
			horas_semanales: null
		});
	});

	it.each([
		['sin apellido', { apellido: ' ' }],
		['email', { email: 'ana' }],
		['fecha que no existe', { fecha_ingreso: '2026-02-31' }],
		['horas en cero', { horas_semanales: 0 }],
		['más horas que las de la semana', { horas_semanales: 169 }],
		['nacimiento futuro', { fecha_nacimiento: '2999-01-01' }],
		['ingreso antes de nacer', { fecha_nacimiento: '2000-01-01', fecha_ingreso: '1999-01-01' }]
	])('rechaza %s', (_, cambios) => expect(valido(cambios).success).toBe(false));

	it('la baja no puede ser futura', () => {
		const baja = (fecha: string) => v.safeParse(BajaSchema, { id: 1, fecha }).success;
		expect(baja(fechaInput())).toBe(true);
		expect(baja(sumarDias(fechaInput(), 1))).toBe(false);
	});
});
