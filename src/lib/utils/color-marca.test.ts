import { describe, expect, it } from 'vitest';
import { colorDominante, contraste, estiloDeMarca, tonosDeMarca } from './color-marca';

const niveles = ['00', '33', '66', '99', 'cc', 'ff'];
const todos = niveles.flatMap((r) => niveles.flatMap((g) => niveles.map((b) => `#${r}${g}${b}`)));

describe('tonos de marca', () => {
	it('cualquier color elegido queda legible en claro y en oscuro', () => {
		for (const color of todos) {
			const { claro, oscuro } = tonosDeMarca(color)!;
			expect(contraste(claro.primary, '#ffffff'), color).toBeGreaterThanOrEqual(4.5);
			expect(contraste(claro.primary, claro.contenido), color).toBeGreaterThanOrEqual(4.5);
			expect(contraste(oscuro.primary, '#1a1c21'), color).toBeGreaterThanOrEqual(4.5);
			expect(contraste(oscuro.primary, oscuro.contenido), color).toBeGreaterThanOrEqual(4.5);
		}
	});

	it('respeta un color que ya se lee bien', () => {
		expect(tonosDeMarca('#1e3a8a')!.claro.primary).toBe('#1e3a8a');
	});

	it('sin un color válido no cambia nada', () => {
		for (const valor of [null, undefined, '', 'rojo', '#fff', '#12345g', '#000000;}body{']) {
			expect(estiloDeMarca(valor)).toBe('');
		}
	});

	it('toma del logo el color más usado, sin blancos, grises ni transparentes', () => {
		const pixeles = new Uint8ClampedArray([
			...[255, 255, 255, 255],
			...[255, 255, 255, 255],
			...[0, 0, 255, 0],
			...[200, 20, 20, 255],
			...[202, 22, 22, 255],
			...[20, 150, 20, 255]
		]);
		expect(colorDominante(pixeles)).toBe('#c91515');
		expect(colorDominante(new Uint8ClampedArray([128, 128, 128, 255]))).toBeNull();
	});
});
