import { describe, expect, it } from 'vitest';
import { calcularFactura, fechaArca, fechaDesdeArca, urlQrArca } from './facturas';

describe('calcularFactura', () => {
	it('desarma el precio final igual que Manager', () => {
		const t = calcularFactura([{ cantidad: 1, precio_unitario: 4264000, alicuota: '21' }], true);
		expect(t.neto_gravado).toBe(3523966.94);
		expect(t.iva).toBe(740033.06);
		expect(t.total).toBe(4264000);
	});

	it('suma IVA cuando los precios son netos', () => {
		const t = calcularFactura(
			[
				{ cantidad: 2, precio_unitario: 1000, alicuota: '21' },
				{ cantidad: 1, precio_unitario: 500, alicuota: '10.5' }
			],
			false
		);
		expect(t.neto_gravado).toBe(2500);
		expect(t.iva).toBe(472.5);
		expect(t.total).toBe(2972.5);
		expect(t.alicuotas).toEqual([
			{ alicuota: '21', base: 2000, iva: 420 },
			{ alicuota: '10.5', base: 500, iva: 52.5 }
		]);
	});

	it('separa exento y no gravado del neto', () => {
		const t = calcularFactura(
			[
				{ cantidad: 1, precio_unitario: 121, alicuota: '21' },
				{ cantidad: 1, precio_unitario: 50, alicuota: 'exento' },
				{ cantidad: 1, precio_unitario: 30, alicuota: 'no_gravado' }
			],
			true
		);
		expect(t.neto_gravado).toBe(100);
		expect(t.iva).toBe(21);
		expect(t.exento).toBe(50);
		expect(t.no_gravado).toBe(30);
		expect(t.total).toBe(201);
		expect(t.alicuotas.map((a) => a.alicuota)).toEqual(['21']);
	});

	it('el total coincide con la suma de los importes con IVA', () => {
		const t = calcularFactura(
			[
				{ cantidad: 3, precio_unitario: 1234.57, alicuota: '21' },
				{ cantidad: 1, precio_unitario: 999.99, alicuota: '21' }
			],
			true
		);
		expect(t.total).toBe(4703.7);
		expect(t.neto_gravado + t.iva).toBeCloseTo(4703.7, 2);
	});
});

describe('fechas y QR', () => {
	it('formatea la fecha en hora argentina', () => {
		expect(fechaArca(new Date('2026-12-04T02:00:00Z'))).toBe('20261203');
	});

	it('arma el QR de ARCA', () => {
		const url = urlQrArca({
			fecha: new Date('2026-12-03T15:00:00Z'),
			cuit: '30-70733404-1',
			puntoVenta: 5,
			tipoArca: 1,
			numero: 1,
			total: 1210,
			documentoTipo: 80,
			documento: '30-54157523-1',
			cae: '76123456789012'
		});
		const datos = JSON.parse(atob(url.split('p=')[1]));
		expect(datos).toMatchObject({
			ver: 1,
			fecha: '2026-12-03',
			cuit: 30707334041,
			ptoVta: 5,
			tipoCmp: 1,
			nroCmp: 1,
			importe: 1210,
			moneda: 'PES',
			tipoDocRec: 80,
			nroDocRec: 30541575231,
			tipoCodAut: 'E',
			codAut: 76123456789012
		});
	});
});

describe('alícuotas especiales', () => {
	it('desarma precios finales al 10,5 y 27 e informa la tasa cero', () => {
		const t = calcularFactura(
			[
				{ cantidad: 1, precio_unitario: 110.5, alicuota: '10.5' },
				{ cantidad: 1, precio_unitario: 127, alicuota: '27' },
				{ cantidad: 1, precio_unitario: 40, alicuota: '0' }
			],
			true
		);
		expect(t.alicuotas).toEqual([
			{ alicuota: '10.5', base: 100, iva: 10.5 },
			{ alicuota: '27', base: 100, iva: 27 },
			{ alicuota: '0', base: 40, iva: 0 }
		]);
		expect(t.total).toBe(277.5);
	});

	it('lee la fecha de ARCA sin correrla de día', () => {
		expect(fechaArca(fechaDesdeArca('20261231'))).toBe('20261231');
	});
});
