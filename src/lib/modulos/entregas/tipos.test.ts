import { describe, expect, it } from 'vitest';
import { ESTADOS_ENTREGA, admiteAccion, fechaDeEntrega, formatearOrdenEntrega } from './tipos';

describe('órdenes de entrega', () => {
	it('cada acción sale solo de sus estados', () => {
		const desde = (accion: Parameters<typeof admiteAccion>[1]) =>
			ESTADOS_ENTREGA.filter((estado) => admiteAccion(estado, accion));
		expect(desde('editar')).toEqual(['por_preparar']);
		expect(desde('cargar')).toEqual(['preparada']);
		expect(desde('entregar')).toEqual(['preparada', 'en_vehiculo']);
		expect(desde('anular')).not.toContain('anulada');
	});

	it('usa la hora de la tablet, sin salir del rango posible', () => {
		const [creada, medio, ahora, futuro] = [1, 2, 3, 4].map((dia) => new Date(2026, 0, dia));
		expect(fechaDeEntrega(medio, creada, ahora)).toEqual(medio);
		expect(fechaDeEntrega(futuro, creada, ahora)).toEqual(ahora);
		expect(fechaDeEntrega(new Date(0), creada, ahora)).toEqual(creada);
	});

	it('numera con cinco cifras', () => {
		expect(formatearOrdenEntrega(12)).toBe('OE-00012');
	});
});
