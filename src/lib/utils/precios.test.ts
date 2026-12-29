import { describe, expect, it } from 'vitest';
import {
	ajustarPrecioPorCambioDeCosto,
	calcularIva21,
	calcularCostoComposicion,
	calcularMargenDesdePrecio,
	calcularPrecioVenta,
	formatearDosDecimales,
	margenDeLinea,
	parsearNumeroDecimal,
	precioNetoCubreCosto
} from './precios';

describe('quotation pricing', () => {
	it('calculates 21% VAT to two decimal places', () => {
		expect(calcularIva21(100)).toBe(21);
		expect(calcularIva21(12.34)).toBe(2.59);
	});

	it('calculates the sale price from cost and margin', () => {
		expect(calcularPrecioVenta(100, 25)).toBe(133.33);
	});

	it('calculates the margin that reproduces a typed list price', () => {
		expect(calcularMargenDesdePrecio(100, 250)).toBe(60);
		for (const [costo, precio] of [
			[123.45, 300],
			[987.65, 1499.99],
			[3.33, 7.77]
		]) {
			const margen = calcularMargenDesdePrecio(costo, precio)!;
			expect(calcularPrecioVenta(costo, margen)).toBe(precio);
		}
	});

	it('rejects list prices below cost or without cost', () => {
		expect(calcularMargenDesdePrecio(100, 90)).toBeNull();
		expect(calcularMargenDesdePrecio(0, 90)).toBeNull();
	});

	it('formats values with exactly two locale decimals', () => {
		expect(formatearDosDecimales(1234.5)).toBe('1.234,50');
		expect(formatearDosDecimales(12.345)).toBe('12,35');
		expect(formatearDosDecimales(12)).toBe('12,00');
	});

	it('parses decimal prices entered with comma or dot', () => {
		expect(parsearNumeroDecimal('0,5')).toBe(0.5);
		expect(parsearNumeroDecimal('1.234,56')).toBe(1234.56);
		expect(parsearNumeroDecimal('0.5')).toBe(0.5);
		expect(parsearNumeroDecimal('')).toBeNull();
	});

	it('calculates the per-unit cost of associated materials', () => {
		expect(
			calcularCostoComposicion([
				{ cantidad: 2, costo_unitario: 12.5 },
				{ cantidad: 0.5, costo_unitario: 8 }
			])
		).toBe(29);
	});

	it('adds and removes only the material cost difference from a concept price', () => {
		expect(ajustarPrecioPorCambioDeCosto(120, 0, 25.6)).toBe(145.6);
		expect(ajustarPrecioPorCambioDeCosto(145.6, 25.6, 0)).toBe(120);
	});

	it('checks whether the quote net covers all material costs', () => {
		expect(precioNetoCubreCosto(30, 30)).toBe(true);
		expect(precioNetoCubreCosto(29.99, 30)).toBe(false);
	});

	it('calculates the real margin of a line from price and cost', () => {
		expect(margenDeLinea(142.86, 100)).toBe(30);
		expect(margenDeLinea(100, 120)).toBe(-20);
		expect(margenDeLinea(0, 50)).toBe(0);
	});
});
