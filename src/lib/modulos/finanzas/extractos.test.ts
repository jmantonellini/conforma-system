import { describe, expect, it } from 'vitest';
import {
	leerExtracto,
	leerFechaExtracto,
	leerImporte,
	numerosEnTexto,
	sugerirTipo
} from './extractos';

describe('leerImporte', () => {
	it('entiende los formatos de los bancos', () => {
		expect(leerImporte('1.234,56')).toBe(1234.56);
		expect(leerImporte('-1.234,56')).toBe(-1234.56);
		expect(leerImporte('1.234,56-')).toBe(-1234.56);
		expect(leerImporte('(1.234,56)')).toBe(-1234.56);
		expect(leerImporte('$ 4.042.994,26')).toBe(4042994.26);
		expect(leerImporte('1,234.56')).toBe(1234.56);
		expect(leerImporte('1.234')).toBe(1234);
		expect(leerImporte('12.5')).toBe(12.5);
		expect(leerImporte(-50.1)).toBe(-50.1);
		expect(leerImporte('')).toBeNull();
		expect(leerImporte('-')).toBeNull();
		expect(leerImporte('abc')).toBeNull();
	});
});

describe('leerFechaExtracto', () => {
	it('lee fechas de texto, de Excel y objetos Date', () => {
		expect(leerFechaExtracto('01/09/2026')).toBe('2026-09-01');
		expect(leerFechaExtracto('1/9/26')).toBe('2026-09-01');
		expect(leerFechaExtracto('2026-09-01')).toBe('2026-09-01');
		expect(leerFechaExtracto(46266)).toBe('2026-09-01');
		expect(leerFechaExtracto(new Date('2026-09-01T03:00:00Z'))).toBe('2026-09-01');
		expect(leerFechaExtracto('31/02/2026')).toBeNull();
		expect(leerFechaExtracto('Saldo anterior')).toBeNull();
	});
});

describe('leerExtracto', () => {
	it('lee un extracto con débito y crédito, con encabezado de banco arriba', () => {
		const lectura = leerExtracto([
			['Banco Credicoop Coop. Ltdo.'],
			['Cuenta Corriente 191-123-000456/7'],
			[],
			['Fecha', 'Concepto', 'Nro.Cpbte.', 'Débito', 'Crédito', 'Saldo', 'Cód.'],
			['31/08/2026', 'SALDO ANTERIOR', '', '', '', '4.042.994,26', ''],
			[
				'01/09/2026',
				'Pago de cheque electronico 06915125',
				'06915125',
				'59.290,00',
				'',
				'3.983.704,26',
				'123'
			],
			['01/09/2026', 'Impuesto ley 25.413 debito', '', '355,74', '', '3.983.348,52', '45'],
			[
				'02/09/2026',
				'Transferencia recibida - ACME SA',
				'',
				'',
				'1.000.000,00',
				'4.983.348,52',
				'78'
			],
			['', 'Total', '', '59.645,74', '1.000.000,00', '', '']
		]);
		expect(lectura.saldoInicial).toBe(4042994.26);
		expect(lectura.saldoFinal).toBe(4983348.52);
		expect(lectura.desde).toBe('2026-09-01');
		expect(lectura.hasta).toBe('2026-09-02');
		expect(lectura.lineas.map((l) => l.importe)).toEqual([-59290, -355.74, 1000000]);
		expect(lectura.lineas[0].comprobante).toBe('06915125');
		expect(lectura.lineas[0].fila).toBe(6);
	});

	it('ordena del más viejo al más nuevo y calcula el saldo inicial', () => {
		const lectura = leerExtracto([
			['Fecha', 'Comprobante', 'Concepto', 'Importe', 'Saldo'],
			['03/09/2026', '1', 'Comision mantenimiento', '-1.500,00', '8.491,29'],
			['02/09/2026', '2', 'Deposito', '-', '9.991,29'],
			['01/09/2026', '3', 'Transferencia', '1.000,00', '9.991,29']
		]);
		expect(lectura.lineas.map((l) => l.fecha)).toEqual(['2026-09-01', '2026-09-03']);
		expect(lectura.saldoInicial).toBe(8991.29);
		expect(lectura.saldoFinal).toBe(8491.29);
	});

	it('distingue líneas iguales del mismo día', () => {
		const lectura = leerExtracto([
			['Fecha', 'Descripción', 'Débitos', 'Créditos', 'Saldo'],
			['01/09/2026', 'Comision', '100', '', '900'],
			['01/09/2026', 'Comision', '100', '', '800']
		]);
		expect(lectura.lineas[0].referencia).not.toBe(lectura.lineas[1].referencia);
	});

	it('avisa cuando no encuentra las columnas', () => {
		expect(() => leerExtracto([['Nombre', 'Apellido']])).toThrow(/columnas/);
	});
});

describe('sugerirTipo', () => {
	it('propone gasto bancario para comisiones e impuestos', () => {
		expect(sugerirTipo({ importe: -355.74, descripcion: 'Impuesto Ley 25.413' })).toBe(
			'gasto_bancario'
		);
		expect(sugerirTipo({ importe: -1500, descripcion: 'COMISION MANTENIMIENTO' })).toBe(
			'gasto_bancario'
		);
		expect(sugerirTipo({ importe: -1500, descripcion: 'Transferencia a terceros' })).toBe('egreso');
		expect(sugerirTipo({ importe: 1500, descripcion: 'Transferencia recibida' })).toBe('ingreso');
	});
});

describe('numerosEnTexto', () => {
	it('saca los números largos sin ceros adelante', () => {
		expect(numerosEnTexto('Pago cheque 06915125 suc 191')).toEqual(new Set(['6915125']));
	});
});
