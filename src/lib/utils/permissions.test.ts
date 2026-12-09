import { describe, expect, it } from 'vitest';
import { can, veAlgunImporte, tieneImportes } from './permissions';
import { normalizarPrecioPendiente } from './precios';

describe('importes permission', () => {
	it('grants amounts only in the module that has them', () => {
		const user = { rol: { nombre: 'oficina_tecnica' } };
		const permisos = [{ modulo: 'cotizaciones', accion: 'importes' }];

		expect(tieneImportes(user, permisos, 'cotizaciones')).toBe(true);
		expect(tieneImportes(user, permisos, 'insumos')).toBe(false);
		expect(tieneImportes(user, permisos, 'productos')).toBe(false);
		expect(veAlgunImporte(user, permisos)).toBe(true);
	});

	it('denies access when the grant is missing', () => {
		const user = { rol: { nombre: 'ventas' } };

		expect(tieneImportes(user, [{ modulo: 'cotizaciones', accion: 'edit' }], 'cotizaciones')).toBe(
			false
		);
		expect(veAlgunImporte(user, [{ modulo: 'cotizaciones', accion: 'edit' }])).toBe(false);
	});

	it('keeps the admin bypass', () => {
		const user = { rol: { nombre: 'admin' } };

		expect(tieneImportes(user, [], 'pedidos')).toBe(true);
		expect(can(user, [], 'reportes', 'importes')).toBe(true);
	});

	it('converts an empty pending price into zero so the order can be created', () => {
		expect(normalizarPrecioPendiente('')).toBe(0);
		expect(normalizarPrecioPendiente(null)).toBe(0);
		expect(normalizarPrecioPendiente('1250,50')).toBe(1250.5);
	});
});
