import { describe, expect, it } from 'vitest';
import { seccionesHabilitadas } from './tipos';

const ver = (modulos: string[], importes: boolean, personal: boolean) =>
	seccionesHabilitadas(modulos, { importes, personal }).map((seccion) => seccion.valor);

describe('secciones de reportes', () => {
	it('rentabilidad pide ver importes', () => {
		expect(ver(['pedidos'], false, false)).toEqual(['ventas']);
		expect(ver(['pedidos'], true, false)).toEqual(['ventas', 'rentabilidad']);
	});

	it('altas y bajas pide el módulo y además poder ver Personal', () => {
		expect(ver(['personal'], true, false)).toEqual([]);
		expect(ver(['personal'], false, true)).toEqual(['personal']);
		expect(ver([], true, true)).toEqual([]);
	});
});
