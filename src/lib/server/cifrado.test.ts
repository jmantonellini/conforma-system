import { beforeEach, expect, it, vi } from 'vitest';
import { cifradoDisponible, cifrar, descifrar } from './cifrado';

const entorno = vi.hoisted(() => ({ clave: undefined as string | undefined }));
vi.mock('$app/env/private', () => ({
	get CLAVE_SECRETOS() {
		return entorno.clave;
	}
}));

beforeEach(() => {
	entorno.clave = 'a1'.repeat(32);
});

it('devuelve lo mismo que guardó, y cada vez lo cifra distinto', () => {
	const uno = cifrar('secreto ñ', 'arca:1');
	expect(uno).not.toContain('secreto');
	expect(cifrar('secreto ñ', 'arca:1')).not.toBe(uno);
	expect(descifrar(uno, 'arca:1')).toBe('secreto ñ');
});

it('no se puede leer desde otra empresa, con otra clave ni alterado', () => {
	const cifrado = cifrar('secreto', 'arca:1');
	expect(() => descifrar(cifrado, 'arca:2')).toThrow();
	expect(() => descifrar(cifrado.slice(0, -2) + 'zz', 'arca:1')).toThrow();
	expect(() => descifrar('secreto', 'arca:1')).toThrow('formato');
	entorno.clave = 'b2'.repeat(32);
	expect(() => descifrar(cifrado, 'arca:1')).toThrow();
});

it('sin una clave válida no cifra', () => {
	for (const clave of [undefined, '', 'corta', 'z'.repeat(64)]) {
		entorno.clave = clave;
		expect(cifradoDisponible()).toBe(false);
		expect(() => cifrar('x', 'y')).toThrow('CLAVE_SECRETOS');
	}
});
