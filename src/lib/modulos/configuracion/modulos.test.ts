import { describe, expect, it } from 'vitest';
import { moduloHabilitado, modulosActivos, TODOS_LOS_MODULOS } from './modulos';
import { can } from '#lib/utils/permissions.ts';

describe('módulos por empresa', () => {
	it('sin lista habilita todo', () => {
		expect(moduloHabilitado(null, 'finanzas')).toBe(true);
	});

	it('los módulos base siempre están', () => {
		expect(moduloHabilitado([], 'contactos')).toBe(true);
		expect(moduloHabilitado([], 'configuracion')).toBe(true);
		expect(moduloHabilitado([], 'personal')).toBe(true);
	});

	it('apaga los que no se contrataron', () => {
		expect(moduloHabilitado(['cotizaciones'], 'finanzas')).toBe(false);
		expect(moduloHabilitado(['cotizaciones'], 'cotizaciones')).toBe(true);
	});

	it('apaga en cadena lo que pierde sus requisitos', () => {
		const activos = modulosActivos(['fabricacion', 'productos', 'stock', 'envios']);
		expect([...activos].sort()).toEqual(['productos', 'stock']);
	});

	it('autopartes necesita productos', () => {
		expect(moduloHabilitado(['autopartes'], 'autopartes')).toBe(false);
		expect(moduloHabilitado(['productos', 'autopartes'], 'autopartes')).toBe(true);
		expect(moduloHabilitado(['productos'], 'autopartes')).toBe(false);
	});

	it('entregas necesita insumos', () => {
		expect(moduloHabilitado(['entregas'], 'entregas')).toBe(false);
		expect(moduloHabilitado(['insumos', 'entregas'], 'entregas')).toBe(true);
	});

	it('todos los módulos juntos quedan activos', () => {
		expect(modulosActivos(TODOS_LOS_MODULOS).size).toBe(TODOS_LOS_MODULOS.length);
	});

	it('ni el admin ve un módulo apagado', () => {
		const admin = { rol: { nombre: 'admin' }, modulos: ['cotizaciones'] };
		expect(can(admin, [], 'finanzas')).toBe(false);
		expect(can(admin, [], 'cotizaciones', 'delete')).toBe(true);
	});
});
