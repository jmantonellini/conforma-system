import { describe, expect, it } from 'vitest';
import { convertirPrecio, costoConFlete, costoDesdeCompra, enUnidadBase } from './presentaciones';

describe('presentaciones', () => {
	it('convierte lo comprado a la unidad base', () => {
		expect(enUnidadBase(3, 100)).toBe(300);
		expect(enUnidadBase(0.1, 3)).toBe(0.3);
		expect(enUnidadBase(2, 1)).toBe(2);
	});

	it('pasa el precio de la caja en pesos a costo unitario en dólares con flete', () => {
		expect(
			costoDesdeCompra({ precio: 165000, factor: 100, moneda: 'ARS', tipoCambio: 1650, flete: 10 })
		).toBeCloseTo(1.1, 6);
	});

	it('no necesita tipo de cambio si la compra es en dólares', () => {
		expect(
			costoDesdeCompra({ precio: 50, factor: 5, moneda: 'USD', tipoCambio: null, flete: 0 })
		).toBe(10);
	});

	it('no inventa un costo si falta el tipo de cambio', () => {
		expect(
			costoDesdeCompra({ precio: 50, factor: 5, moneda: 'ARS', tipoCambio: null, flete: 0 })
		).toBeNull();
		expect(convertirPrecio(10, 'USD', 'ARS', undefined)).toBeNull();
	});
});

describe('flete', () => {
	it('recarga el costo por el porcentaje y sin flete no lo cambia', () => {
		expect(costoConFlete(200, 15)).toBeCloseTo(230, 6);
		expect(costoConFlete(200)).toBe(200);
	});
});
