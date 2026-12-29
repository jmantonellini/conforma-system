import { expect, it } from 'vitest';
import { fechaIngresoInicial } from './empleados';

const noche = new Date('2026-11-18T01:30:00Z');

it('editar un empleado sin fecha de ingreso no le propone ninguna', () => {
	expect(fechaIngresoInicial({ fecha_ingreso: null }, noche)).toBe('');
	expect(fechaIngresoInicial({ fecha_ingreso: new Date('2020-03-05') }, noche)).toBe('2020-03-05');
});

it('un empleado nuevo propone la fecha argentina de hoy', () => {
	expect(fechaIngresoInicial(null, noche)).toBe('2026-11-17');
});
