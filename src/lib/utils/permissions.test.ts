import { describe, expect, it } from 'vitest';
import { can, esRol, veAlgunImporte, tieneImportes } from './permissions';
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

describe('can', () => {
	const permisos = [{ modulo: 'pedidos', accion: 'view' }];

	it('exige usuario y asume la acción ver', () => {
		expect(can(null, permisos, 'pedidos')).toBe(false);
		expect(can({ rol: { nombre: 'ventas' } }, permisos, 'pedidos')).toBe(true);
		expect(can({ rol: { nombre: 'ventas' } }, permisos, 'pedidos', 'delete')).toBe(false);
		expect(esRol(null, 'admin')).toBe(false);
	});

	it('finanzas cuenta como ver importes mientras esté contratado', () => {
		const finanzas = [{ modulo: 'finanzas', accion: 'view' }];
		expect(veAlgunImporte({ rol: { nombre: 'ventas' } }, finanzas)).toBe(true);
		expect(veAlgunImporte({ rol: { nombre: 'ventas' }, modulos: [] }, finanzas)).toBe(false);
		expect(veAlgunImporte(null, finanzas)).toBe(false);
	});
});

describe('límite por sede', () => {
	const permisos = ['finanzas', 'configuracion', 'pedidos', 'entregas', 'personal'].map(
		(modulo) => ({ modulo, accion: 'view' })
	);
	const usuario = (limite_sede: number | null) => ({ rol: { nombre: 'supervisor' }, limite_sede });
	const visibles = (limite: number | null) =>
		['finanzas', 'facturas', 'configuracion', 'pedidos', 'entregas', 'personal'].filter((modulo) =>
			can(usuario(limite), permisos, modulo)
		);

	it('deja afuera lo que no se divide por sede, pero no las facturas', () => {
		expect(visibles(3)).toEqual(['facturas', 'entregas', 'personal']);
		expect(visibles(0)).toEqual(['facturas', 'entregas', 'personal']);
		expect(visibles(null)).toHaveLength(6);
	});

	it('facturas depende del permiso de finanzas', () => {
		expect(can(usuario(3), [{ modulo: 'entregas', accion: 'view' }], 'facturas')).toBe(false);
	});
});
