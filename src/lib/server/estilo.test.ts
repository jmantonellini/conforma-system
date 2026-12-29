import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aplicarEstilo, usaEstiloTaller } from './estilo.ts';

describe('estilo de la interfaz', () => {
	it('solo se activa con el valor exacto', () => {
		expect(usaEstiloTaller('taller')).toBe(true);
		for (const valor of [undefined, '', 'true', 'staging', 'Taller']) {
			expect(usaEstiloTaller(valor)).toBe(false);
		}
	});

	it('marca la plantilla real y no toca el resto del documento', () => {
		const plantilla = readFileSync('src/app.html', 'utf8');
		const marcada = aplicarEstilo(plantilla);
		expect(marcada).toContain('data-estilo="taller"');
		expect(marcada.replace(' data-estilo="taller"', '')).toBe(plantilla);
	});

	it('todas las reglas del estilo dependen del atributo', () => {
		const css = readFileSync('src/routes/estilo-taller.css', 'utf8');
		const selectores = [...css.matchAll(/^(?!\s|})(.+)\{$/gm)].map(([, selector]) => selector);
		expect(selectores.length).toBeGreaterThan(0);
		for (const selector of selectores) {
			expect(selector).toMatch(/^:root\[data-estilo='taller'\]/);
		}
	});
});
