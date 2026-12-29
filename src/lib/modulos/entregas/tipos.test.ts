import { describe, expect, it } from 'vitest';
import { ESTADOS_ENTREGA, admiteAccion, formatearOrdenEntrega } from './tipos';

describe('órdenes de entrega', () => {
	it('cada acción sale solo de sus estados', () => {
		const desde = (accion: Parameters<typeof admiteAccion>[1]) =>
			ESTADOS_ENTREGA.filter((estado) => admiteAccion(estado, accion));
		expect(desde('editar')).toEqual(['por_preparar']);
		expect(desde('cargar')).toEqual(['preparada']);
		expect(desde('entregar')).toEqual(['preparada', 'en_vehiculo']);
		expect(desde('anular')).not.toContain('anulada');
	});

	it('numera con cinco cifras', () => {
		expect(formatearOrdenEntrega(12)).toBe('OE-00012');
	});
});
