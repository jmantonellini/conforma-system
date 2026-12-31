import { describe, expect, it } from 'vitest';
import {
	apellidoPrimero,
	coordenadas,
	costoOdoo,
	cuitUtil,
	estadoEntrega,
	funcionesOdoo,
	horas,
	instante,
	numerarOrdenes,
	repartidor,
	separarAtributos,
	separarNombre,
	textoHorario,
	textoPlano,
	traducido
} from '../../../../scripts/odoo/convertir.mjs';

describe('conversión de datos de Odoo', () => {
	it('elige el texto en español y tolera los vacíos', () => {
		expect(traducido({ en_US: 'Gloves', es_AR: 'Guantes' })).toBe('Guantes');
		expect(traducido({ en_US: 'Gloves' })).toBe('Gloves');
		expect(traducido('  Lavandina  5 L ')).toBe('Lavandina 5 L');
		expect(traducido(null)).toBe('');
	});

	it('pasa las notas con formato a texto', () => {
		expect(textoPlano('<p>Uno</p><p>Dos &amp; tres</p>')).toBe('Uno\nDos & tres');
		expect(textoPlano('<p><br></p>')).toBeNull();
	});

	it('toma el costo de cualquiera de las empresas', () => {
		expect(costoOdoo({ 1: 0, 3: 125.5 })).toBe(125.5);
		expect(costoOdoo(80)).toBe(80);
		expect(costoOdoo(null)).toBe(0);
	});

	it('lee las fechas de Odoo como UTC', () => {
		expect(instante('2026-11-02 14:30:00')?.toISOString()).toBe('2026-11-02T14:30:00.000Z');
		expect(instante(null)).toBeNull();
	});

	it('entiende las horas semanales escritas a mano', () => {
		expect(horas('44 hs')).toBe(44);
		expect(horas('22,5')).toBe(22.5);
		expect(horas('a convenir')).toBeNull();
		expect(horas('400')).toBeNull();
	});

	it('frena ante un estado que no conoce', () => {
		expect(estadoEntrega('confirmed')).toBe('en_vehiculo');
		expect(() => estadoEntrega('raro')).toThrow('raro');
		expect(() => estadoEntrega('constructor')).toThrow();
	});

	it('conserva el número de cada orden y no repite', () => {
		const numeros = numerarOrdenes(
			[
				{ id: 1, name: 'OI/2026/00007' },
				{ id: 2, name: 'OI/2027/00007' },
				{ id: 3, name: 'Nuevo' },
				{ id: 4, name: 'OI/2026/00003' }
			],
			[3]
		);
		expect([...numeros]).toEqual([
			[1, 7],
			[2, 8],
			[3, 9],
			[4, 10]
		]);
	});

	it('separa nombre y apellido según cómo los escriben', () => {
		expect(apellidoPrimero(['Paz Ana', 'Rossi Juan Pablo', 'Laura Gómez'])).toBe(true);
		expect(apellidoPrimero(['Ana Paz', 'Juan Pablo Rossi', 'Gómez Laura'])).toBe(false);
		expect(separarNombre('Paz, Ana', false)).toEqual({ apellido: 'Paz', nombre: 'Ana' });
		expect(separarNombre('Rossi Juan Pablo', true)).toEqual({
			apellido: 'Rossi',
			nombre: 'Juan Pablo'
		});
		expect(separarNombre('Juan Pablo Rossi', false)).toEqual({
			nombre: 'Juan Pablo',
			apellido: 'Rossi'
		});
		expect(separarNombre('Martin Laura', true)).toEqual({ apellido: 'Martin', nombre: 'Laura' });
		expect(separarNombre('Nelida', false)).toEqual({ nombre: 'Nelida', apellido: '-' });
	});

	it('descarta un CUIT inválido y las coordenadas en cero', () => {
		expect(cuitUtil('20-12345678-6')).toBe('20123456786');
		expect(cuitUtil('20-12345678-0')).toBeNull();
		expect(coordenadas(-31.4, -64.2)).toEqual([-31.4, -64.2]);
		expect(coordenadas(0, 0)).toEqual([null, null]);
	});

	it('lleva el atributo MARCA a la marca y el resto a la variante', () => {
		expect(
			separarAtributos([
				{ atributo: 'MARCA', valor: 'Elite' },
				{ atributo: 'Talle', valor: 'M' },
				{ atributo: 'Color', valor: 'Azul' }
			])
		).toEqual({ marca: 'Elite', variante: 'M · Azul' });
		expect(separarAtributos([])).toEqual({ marca: null, variante: null });
	});

	it('distingue los nombres repetidos sin mirar tildes ni mayúsculas', () => {
		const unico = repartidor(['Córdoba']);
		expect([unico('cordoba'), unico('Cordoba'), unico('Otro')]).toEqual([
			'cordoba 2',
			'Cordoba 3',
			'Otro'
		]);
	});

	it('escribe los horarios para la ficha', () => {
		expect(textoHorario({ day_of_week: 'monday', start_time: 8.5, end_time: 12 }, 'Banco')).toBe(
			'Banco: lunes de 08:30 a 12:00'
		);
	});

	it('da el rol por el grupo con nombre y no por el permiso que tienen casi todos', () => {
		const roles = (nombres: string[], tieneLugares = false) =>
			funcionesOdoo({
				grupos: new Set(
					nombres.map((nombre) =>
						nombre.includes('.')
							? nombre
							: `cleangroup_operations.group_cleangroup_supply_${nombre}`
					)
				),
				tieneLugares
			});
		expect(roles(['base.group_system', 'manager'])).toEqual(['admin']);
		expect(roles(['manager', 'order_user', 'user', 'stock.group_stock_manager'])).toEqual([
			'logistica'
		]);
		expect(roles(['manager', 'order_user', 'user'])).toEqual(['encargado']);
		expect(roles(['manager', 'user'])).toEqual(['supervisor']);
		expect(roles(['manager', 'hr.group_hr_user'], true)).toEqual(['supervisor', 'rrhh']);
		expect(roles(['manager', 'hr.group_hr_user'])).toEqual(['rrhh']);
		expect(roles([])).toEqual(['consulta']);
	});
});
