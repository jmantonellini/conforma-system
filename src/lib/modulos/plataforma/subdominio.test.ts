import { describe, expect, it } from 'vitest';
import { destinoDelHost, problemaSubdominio, sugerirSubdominio } from './subdominio';

describe('destinoDelHost', () => {
	it('sin dominio base todo es libre', () => {
		expect(destinoDelHost('taller.ejemplo.com.ar', undefined)).toEqual({ tipo: 'libre' });
	});

	it('reconoce el subdominio de una empresa, con puerto y mayúsculas', () => {
		expect(destinoDelHost('Taller-Sur.Ejemplo.com.ar:443', 'ejemplo.com.ar')).toEqual({
			tipo: 'empresa',
			subdominio: 'taller-sur'
		});
	});

	it('el dominio base y www son la raíz', () => {
		expect(destinoDelHost('ejemplo.com.ar', 'ejemplo.com.ar')).toEqual({ tipo: 'raiz' });
		expect(destinoDelHost('www.ejemplo.com.ar', 'ejemplo.com.ar')).toEqual({ tipo: 'raiz' });
	});

	it('otros dominios y subdominios anidados quedan libres', () => {
		expect(destinoDelHost('app.conformainox.com.ar', 'ejemplo.com.ar')).toEqual({ tipo: 'libre' });
		expect(destinoDelHost('a.b.ejemplo.com.ar', 'ejemplo.com.ar')).toEqual({ tipo: 'libre' });
		expect(destinoDelHost('otroejemplo.com.ar', 'ejemplo.com.ar')).toEqual({ tipo: 'libre' });
	});

	it('funciona con localhost para probar', () => {
		expect(destinoDelHost('taller.localhost:5174', 'localhost')).toEqual({
			tipo: 'empresa',
			subdominio: 'taller'
		});
	});
});

describe('subdominios', () => {
	it('sugiere uno a partir de la razón social', () => {
		expect(sugerirSubdominio('Escapes Ñandú S.R.L.')).toBe('escapes-nandu');
		expect(sugerirSubdominio('  Taller  Prueba C  ')).toBe('taller-prueba-c');
	});

	it('rechaza los inválidos y reservados', () => {
		expect(problemaSubdominio('ok')).not.toBeNull();
		expect(problemaSubdominio('-taller')).not.toBeNull();
		expect(problemaSubdominio('Taller')).not.toBeNull();
		expect(problemaSubdominio('www')).toBe('Ese subdominio está reservado');
		expect(problemaSubdominio('taller-sur')).toBeNull();
	});
});
