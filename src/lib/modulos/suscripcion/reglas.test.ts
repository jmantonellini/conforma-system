import { describe, expect, it } from 'vitest';
import {
	accesoSuscripcion,
	ESTADO_POR_MP,
	pagadoHastaTrasCobro,
	sumarDias,
	sumarMes
} from './reglas';

const d = (texto: string) => new Date(`${texto}T12:00:00Z`);

describe('accesoSuscripcion', () => {
	const base = { facturacion: 'suscripcion' as const, estado: 'prueba' as const };

	it('las exentas no se bloquean nunca', () => {
		expect(
			accesoSuscripcion({ ...base, facturacion: 'exenta', prueba_hasta: null, pagado_hasta: null })
		).toEqual({ tipo: 'libre' });
	});

	it('vigente durante la prueba', () => {
		const acceso = accesoSuscripcion(
			{ ...base, prueba_hasta: d('2026-12-20'), pagado_hasta: null },
			d('2026-12-10')
		);
		expect(acceso.tipo).toBe('vigente');
	});

	it('toma la fecha más lejana entre prueba y pago', () => {
		const acceso = accesoSuscripcion(
			{ ...base, prueba_hasta: d('2026-12-01'), pagado_hasta: d('2027-01-10') },
			d('2026-12-20')
		);
		expect(acceso).toEqual({ tipo: 'vigente', hasta: d('2027-01-10') });
	});

	it('da 7 días de gracia y después bloquea', () => {
		const datos = { ...base, prueba_hasta: d('2026-12-10'), pagado_hasta: null };
		expect(accesoSuscripcion(datos, d('2026-12-15')).tipo).toBe('gracia');
		expect(accesoSuscripcion(datos, d('2026-12-17')).tipo).toBe('gracia');
		expect(accesoSuscripcion(datos, d('2026-12-18')).tipo).toBe('bloqueada');
	});

	it('sin fechas queda bloqueada', () => {
		expect(
			accesoSuscripcion({ ...base, estado: 'pendiente', prueba_hasta: null, pagado_hasta: null })
				.tipo
		).toBe('bloqueada');
	});
});

describe('cobros', () => {
	it('sumarMes respeta el fin de mes', () => {
		expect(sumarMes(d('2027-01-31'))).toEqual(d('2027-02-28'));
		expect(sumarMes(d('2026-12-15'))).toEqual(d('2027-01-15'));
	});

	it('un cobro durante la prueba suma el mes después de la prueba', () => {
		expect(
			pagadoHastaTrasCobro({ prueba_hasta: d('2026-12-20'), pagado_hasta: null }, d('2026-12-10'))
		).toEqual(d('2027-01-20'));
	});

	it('un cobro atrasado cuenta desde hoy', () => {
		expect(
			pagadoHastaTrasCobro(
				{ prueba_hasta: d('2026-11-01'), pagado_hasta: d('2026-12-01') },
				d('2026-12-05')
			)
		).toEqual(d('2027-01-05'));
	});

	it('cobros seguidos se acumulan', () => {
		expect(
			pagadoHastaTrasCobro({ prueba_hasta: null, pagado_hasta: d('2027-01-15') }, d('2026-12-15'))
		).toEqual(d('2027-02-15'));
	});
});

describe('bordes del acceso', () => {
	const datos = {
		facturacion: 'suscripcion' as const,
		estado: 'activa' as const,
		prueba_hasta: null,
		pagado_hasta: d('2026-12-10')
	};

	it('el último instante cuenta como vigente y como gracia', () => {
		expect(accesoSuscripcion(datos, d('2026-12-10')).tipo).toBe('vigente');
		expect(accesoSuscripcion(datos, d('2026-12-17'))).toEqual({
			tipo: 'gracia',
			hasta: d('2026-12-10'),
			bloqueaEl: sumarDias(d('2026-12-10'), 7)
		});
	});

	it('sin estado de suscripción es libre', () => {
		expect(accesoSuscripcion({ ...datos, estado: null })).toEqual({ tipo: 'libre' });
	});

	it('una suscripción cancelada conserva lo ya pagado', () => {
		expect(accesoSuscripcion({ ...datos, estado: 'cancelada' }, d('2026-12-01')).tipo).toBe(
			'vigente'
		);
	});

	it('traduce las dos grafías de cancelado de Mercado Pago', () => {
		expect([ESTADO_POR_MP.cancelled, ESTADO_POR_MP.canceled]).toEqual(['cancelada', 'cancelada']);
		expect(ESTADO_POR_MP.authorized).toBe('activa');
	});
});
