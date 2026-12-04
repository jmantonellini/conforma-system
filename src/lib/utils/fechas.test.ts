import { describe, expect, it } from 'vitest';
import { fechaDesdeInput, fechaInput, haceCuanto, leerFecha, textoFecha } from './fechas';

describe('haceCuanto', () => {
	const ahora = new Date('2026-11-12T15:00:00');

	it('describe los tiempos recientes en minutos y horas', () => {
		expect(haceCuanto(new Date('2026-11-12T14:59:40'), ahora)).toBe('Recién');
		expect(haceCuanto(new Date('2026-11-12T14:45:00'), ahora)).toBe('Hace 15 min');
		expect(haceCuanto(new Date('2026-11-12T12:00:00'), ahora)).toBe('Hace 3 h');
	});

	it('vacío sin fecha', () => {
		expect(haceCuanto(null, ahora)).toBe('');
	});
});

describe('fechaInput', () => {
	it('usa el día de Argentina aunque en UTC ya sea el siguiente', () => {
		expect(fechaInput(new Date('2026-11-18T01:30:00Z'))).toBe('2026-11-17');
		expect(fechaInput(new Date('2026-11-18T15:00:00Z'))).toBe('2026-11-18');
	});

	it('ida y vuelta con fechaDesdeInput', () => {
		expect(fechaInput(fechaDesdeInput('2026-10-29'))).toBe('2026-10-29');
	});
});

describe('leerFecha', () => {
	it('acepta los formatos que se escriben a mano', () => {
		expect(leerFecha('4/12/2026')).toBe('2026-12-04');
		expect(leerFecha('04-12-26')).toBe('2026-12-04');
		expect(leerFecha('04122026')).toBe('2026-12-04');
		expect(leerFecha('4.12', '2026-05-01')).toBe('2026-12-04');
		expect(leerFecha('  ')).toBe('');
	});

	it('rechaza fechas que no existen', () => {
		expect(leerFecha('31/2/2026')).toBeNull();
		expect(leerFecha('hola')).toBeNull();
		expect(leerFecha('1/13/2026')).toBeNull();
	});

	it('muestra el valor como dd/mm/aaaa', () => {
		expect(textoFecha('2026-12-04')).toBe('04/12/2026');
		expect(textoFecha('')).toBe('');
	});
});
