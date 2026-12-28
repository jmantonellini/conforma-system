import { describe, expect, it } from 'vitest';
import { bultosPara, calcularReposicion } from './reposicion';

const regla = { minimo: 10, maximo: 50, multiplo: 1 };

describe('calcularReposicion', () => {
	it('no pide si el stock llega justo al mínimo', () => {
		expect(calcularReposicion({ ...regla, stock: 10, enCamino: 0 })).toEqual({
			estado: 'cubierto',
			sugerido: 0
		});
	});

	it('pide hasta el máximo', () => {
		expect(calcularReposicion({ ...regla, stock: 3, enCamino: 0 }).sugerido).toBe(47);
	});

	it('no vuelve a pedir lo que ya está en camino', () => {
		expect(calcularReposicion({ ...regla, stock: 3, enCamino: 47 })).toEqual({
			estado: 'pedido',
			sugerido: 0
		});
	});

	it('descuenta lo que está en camino cuando no alcanza', () => {
		expect(calcularReposicion({ ...regla, stock: 3, enCamino: 5 }).sugerido).toBe(42);
	});

	it('redondea hacia arriba al múltiplo', () => {
		expect(calcularReposicion({ ...regla, multiplo: 12, stock: 3, enCamino: 0 }).sugerido).toBe(48);
	});

	it('no suma un múltiplo de más por los decimales', () => {
		expect(
			calcularReposicion({ minimo: 0.2, maximo: 0.3, multiplo: 0.1, stock: 0, enCamino: 0 })
				.sugerido
		).toBe(0.3);
	});

	it('cubre también un stock negativo', () => {
		expect(calcularReposicion({ ...regla, stock: -5, enCamino: 0 }).sugerido).toBe(55);
	});
});

describe('bultosPara', () => {
	it('compra bultos enteros', () => {
		expect(bultosPara(47, 20)).toBe(3);
		expect(bultosPara(40, 20)).toBe(2);
	});

	it('sin presentación deja la cantidad como está', () => {
		expect(bultosPara(4.5, 1)).toBe(4.5);
	});
});
