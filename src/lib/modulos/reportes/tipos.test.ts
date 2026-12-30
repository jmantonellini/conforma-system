import { describe, expect, it } from 'vitest';
import { seccionesHabilitadas } from './tipos';

const ver = (modulos: string[], importes: boolean, personal: boolean) =>
	seccionesHabilitadas(modulos, { importes, personal }).map((seccion) => seccion.valor);

describe('secciones de reportes', () => {
	it('rentabilidad pide ver importes', () => {
		expect(ver(['pedidos'], false, false)).toEqual(['ventas']);
		expect(ver(['pedidos'], true, false)).toEqual(['ventas', 'rentabilidad']);
	});

	it('altas y bajas está en todas las empresas, para quien puede ver Personal', () => {
		expect(ver([], true, false)).toEqual([]);
		expect(ver([], false, true)).toEqual(['personal']);
	});
});
