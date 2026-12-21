import { describe, expect, it } from 'vitest';
import { abreviarEnlace, separarEnlaces } from './enlaces';

describe('separarEnlaces', () => {
	it('separa el enlace del texto y conserva los saltos de línea', () => {
		expect(separarEnlaces('Mirá\nhttps://a.com/x?b=1#c\n2x3 está bien?')).toEqual([
			{ texto: 'Mirá\n' },
			{ texto: 'https://a.com/x?b=1#c', url: 'https://a.com/x?b=1#c' },
			{ texto: '\n2x3 está bien?' }
		]);
	});

	it('deja afuera la puntuación que cierra la frase', () => {
		expect(separarEnlaces('(ver www.a.com/b).')).toEqual([
			{ texto: '(ver ' },
			{ texto: 'www.a.com/b', url: 'https://www.a.com/b' },
			{ texto: ').' }
		]);
		expect(separarEnlaces('https://a.com/x_(y)')[0].url).toBe('https://a.com/x_(y)');
	});

	it('no convierte otros esquemas ni texto común', () => {
		const texto = 'javascript:alert(1) y 3.5 mm';
		expect(separarEnlaces(texto)).toEqual([{ texto }]);
	});
});

describe('abreviarEnlace', () => {
	it('muestra el dominio y recorta lo largo', () => {
		expect(abreviarEnlace('https://www.a.com/')).toBe('a.com');
		const corto = abreviarEnlace(`https://a.com/${'x'.repeat(300)}`);
		expect(corto).toHaveLength(60);
		expect(corto.endsWith('…')).toBe(true);
	});
});
