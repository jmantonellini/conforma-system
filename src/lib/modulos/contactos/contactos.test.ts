import { describe, expect, it } from 'vitest';
import { sinCuentaComercial } from './contactos.server';

const filas = [{ id: 1, saldo_disponible: 500, porcentaje_compensacion: 10 }];

describe('sinCuentaComercial', () => {
	it('oculta saldo y comisión sin permiso', () => {
		expect(sinCuentaComercial(filas, false)).toEqual([
			{ id: 1, saldo_disponible: null, porcentaje_compensacion: null }
		]);
	});

	it('los deja con permiso', () => {
		expect(sinCuentaComercial(filas, true)).toEqual(filas);
	});
});
