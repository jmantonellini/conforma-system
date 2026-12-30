import { describe, expect, it } from 'vitest';
import { nivelTope, porcentajeTope, topeVisible } from './tope';

describe('tope mensual', () => {
	it('avisa desde el 80% y marca lo que se pasa', () => {
		expect([0, 0.79, 0.8, 1, 1.001].map(nivelTope)).toEqual([
			null,
			null,
			'cerca',
			'cerca',
			'excedido'
		]);
	});

	it('el porcentaje no dice 100% si se pasó ni si todavía no llegó', () => {
		expect([0.997, 1, 1.001, 1.213].map(porcentajeTope)).toEqual(['99%', '100%', '101%', '121%']);
	});

	it('sin permiso de importes solo muestra el uso', () => {
		const tope = { tope: 200, entregado: 100, en_curso: 50 };
		expect(topeVisible(tope, false)).toEqual({ uso: 0.75, importes: null });
		expect(topeVisible(tope, true)).toEqual({ uso: 0.75, importes: tope });
	});
});
