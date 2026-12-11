import { describe, expect, it } from 'vitest';
import { etiquetaPeriodo, resolverPeriodo, valorRango } from './periodos';

describe('resolverPeriodo', () => {
	const hoy = '2026-12-11';

	it('resuelve los períodos predefinidos', () => {
		expect(resolverPeriodo('hoy', hoy)).toEqual({ desde: hoy, hasta: hoy });
		expect(resolverPeriodo('semana', hoy)).toEqual({ desde: '2026-12-07', hasta: '2026-12-13' });
		expect(resolverPeriodo('mes', hoy)).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
		expect(resolverPeriodo('mes_pasado', hoy)).toEqual({
			desde: '2026-11-01',
			hasta: '2026-11-30'
		});
		expect(resolverPeriodo('ultimos_30', hoy)).toEqual({ desde: '2026-11-12', hasta: hoy });
		expect(resolverPeriodo('anio', hoy)).toEqual({ desde: '2026-01-01', hasta: '2026-12-31' });
	});

	it('toma el lunes como inicio de semana, también un domingo', () => {
		expect(resolverPeriodo('semana', '2026-12-13')).toEqual({
			desde: '2026-12-07',
			hasta: '2026-12-13'
		});
	});

	it('resuelve el mes pasado en enero', () => {
		expect(resolverPeriodo('mes_pasado', '2027-01-15')).toEqual({
			desde: '2026-12-01',
			hasta: '2026-12-31'
		});
	});

	it('acepta rangos abiertos y rechaza valores inválidos', () => {
		expect(resolverPeriodo('2026-01-01_2026-01-31')).toEqual({
			desde: '2026-01-01',
			hasta: '2026-01-31'
		});
		expect(resolverPeriodo('2026-01-01_')).toEqual({ desde: '2026-01-01', hasta: undefined });
		expect(resolverPeriodo('_')).toBeNull();
		expect(resolverPeriodo('cualquiera')).toBeNull();
	});

	it('arma valores y etiquetas', () => {
		expect(valorRango('', '')).toBe('');
		expect(valorRango('2026-01-01', '')).toBe('2026-01-01_');
		expect(etiquetaPeriodo('mes')).toBe('Este mes');
		expect(etiquetaPeriodo('2026-01-01_2026-01-31')).toBe('01/01/2026 – 31/01/2026');
		expect(etiquetaPeriodo('_2026-01-31')).toBe('Hasta 31/01/2026');
	});
});
