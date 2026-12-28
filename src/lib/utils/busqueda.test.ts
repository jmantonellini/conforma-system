import { describe, expect, it } from 'vitest';
import { contienePalabras } from './busqueda';

describe('contienePalabras', () => {
	const texto = 'GUA-01 - Guante de nitrilo · Mapa · Talle M';

	it('encuentra palabras salteadas y en cualquier orden', () => {
		expect(contienePalabras(texto, 'guante mapa')).toBe(true);
		expect(contienePalabras(texto, 'talle m guante')).toBe(true);
	});

	it('exige todas las palabras', () => {
		expect(contienePalabras(texto, 'guante bosch')).toBe(false);
	});

	it('una búsqueda vacía coincide con todo', () => {
		expect(contienePalabras(texto, '  ')).toBe(true);
	});
});
