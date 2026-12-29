import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { claveIntento, olvidarIntentos, reservarIntento } from './intentos.server';

const clave = claveIntento('ana', '1.1.1.1');
const agotar = () => Array.from({ length: 10 }, () => reservarIntento(clave));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	olvidarIntentos(clave);
	vi.useRealTimers();
});

it('frena después de 10 fallos, solo a ese usuario desde esa IP, por 15 minutos', () => {
	expect(agotar()).not.toContain(false);
	expect(reservarIntento(clave)).toBe(false);
	expect(reservarIntento(claveIntento('ana', '2.2.2.2'))).toBe(true);
	expect(reservarIntento(claveIntento('eva', '1.1.1.1'))).toBe(true);
	vi.advanceTimersByTime(15 * 60_000 + 1);
	expect(reservarIntento(clave)).toBe(true);
});

it('ingresar bien vuelve la cuenta a cero', () => {
	agotar();
	olvidarIntentos(clave);
	expect(agotar()).not.toContain(false);
});
