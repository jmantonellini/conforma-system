import { describe, expect, it } from 'vitest';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { antiguedad, edad } from './antiguedad';

const dia = fechaDesdeInput;

describe('antigüedad', () => {
	it('cuenta años y meses cumplidos', () => {
		expect(antiguedad(dia('2023-03-10'), dia('2026-05-10'))).toBe('3 años y 2 meses');
		expect(antiguedad(dia('2023-03-10'), dia('2026-05-09'))).toBe('3 años y 1 mes');
		expect(antiguedad(dia('2025-03-10'), dia('2026-03-10'))).toBe('1 año');
		expect(antiguedad(dia('2026-03-10'), dia('2026-04-01'))).toBe('Menos de un mes');
	});

	it('no inventa antigüedad sin ingreso ni antes de empezar', () => {
		expect(antiguedad(null)).toBeNull();
		expect(antiguedad(dia('2026-03-10'), dia('2026-03-01'))).toBeNull();
	});

	it('la edad cambia el día del cumpleaños', () => {
		expect(edad(dia('1990-06-15'), dia('2026-06-14'))).toBe(35);
		expect(edad(dia('1990-06-15'), dia('2026-06-15'))).toBe(36);
		expect(edad(null)).toBeNull();
	});
});
