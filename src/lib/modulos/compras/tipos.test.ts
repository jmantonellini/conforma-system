import { describe, expect, it } from 'vitest';
import { estadoSegunRecepcion, formatearOrdenCompra } from './tipos';

const linea = (cantidad_recibida: number, cantidad = 0.3) => ({ cantidad, cantidad_recibida });

describe('estado de una orden según lo recibido', () => {
	it('distingue sin recibir, parcial y completa', () => {
		expect(estadoSegunRecepcion([linea(0)])).toBeNull();
		expect(estadoSegunRecepcion([linea(0.1), linea(0)])).toBe('parcial');
		expect(estadoSegunRecepcion([linea(0.1 + 0.2), linea(5, 4)])).toBe('recibida');
	});

	it('numera las órdenes con cinco cifras', () => {
		expect(formatearOrdenCompra(42)).toBe('OC-00042');
	});
});
