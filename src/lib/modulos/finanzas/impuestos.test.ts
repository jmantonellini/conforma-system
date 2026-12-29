import { describe, expect, it } from 'vitest';
import {
	alicuotasCompra,
	creditoFiscal,
	lineaSicore,
	lineasCompras,
	lineasVentas,
	numero,
	texto,
	type CompraLibro
} from './impuestos';

const fecha = new Date('2026-12-03T15:00:00Z');

const compra: CompraLibro = {
	fecha,
	tipo: 'FA',
	punto_venta: 3,
	numero: 1234,
	cuit: '30-54157523-1',
	nombre: 'Aceros Ñandú S.A.',
	total: 12350,
	neto_gravado: 10000,
	iva_21: 2100,
	iva_105: 0,
	iva_27: 0,
	no_gravado: 0,
	exento: 0,
	percepcion_iva: 150,
	percepcion_iibb: 100,
	otros_impuestos: 0,
	moneda: 'ARS',
	tipo_cambio: null
};

describe('formato de campos', () => {
	it('escribe importes con dos decimales implícitos y textos sin acentos', () => {
		expect(numero(3523966.94, 15)).toBe('000000352396694');
		expect(numero(1, 10, 6)).toBe('0001000000');
		expect(texto('Ñandú', 8)).toBe('Nandu   ');
	});
});

describe('Libro IVA Digital', () => {
	it('arma ventas con el largo del diseño de ARCA', () => {
		const { comprobantes, alicuotas } = lineasVentas([
			{
				fecha,
				tipo: 'FA',
				punto_venta: 5,
				numero: 1,
				documento_tipo: 80,
				documento: '30-54157523-1',
				nombre: 'VASSALLI FABRIL SOCIEDAD ANONIMA',
				total: 4264000,
				no_gravado: 0,
				exento: 0,
				vencimiento: fecha,
				alicuotas: [{ alicuota: '21', base: 3523966.94, iva: 740033.06 }]
			}
		]);
		expect(comprobantes[0]).toHaveLength(266);
		expect(comprobantes[0].slice(0, 16)).toBe('2026120300100005');
		expect(comprobantes[0].slice(108, 123)).toBe('000000426400000');
		expect(comprobantes[0].slice(228, 243)).toBe('PES000100000010');
		expect(alicuotas[0]).toHaveLength(62);
		expect(alicuotas[0].slice(28)).toBe('0000003523966940005000000074003306');
	});

	it('arma compras con crédito fiscal y percepciones', () => {
		const { comprobantes, alicuotas } = lineasCompras([compra]);
		expect(comprobantes[0]).toHaveLength(325);
		expect(comprobantes[0].slice(74, 104)).toBe('Aceros Nandu S.A.             ');
		expect(comprobantes[0].slice(149, 164)).toBe('000000000015000');
		expect(comprobantes[0].slice(239, 254)).toBe('000000000210000');
		expect(alicuotas).toHaveLength(1);
		expect(alicuotas[0]).toHaveLength(84);
	});

	it('no informa alícuotas ni crédito en comprobantes B y C', () => {
		const { comprobantes, alicuotas } = lineasCompras([{ ...compra, tipo: 'FC', iva_21: 0 }]);
		expect(alicuotas).toHaveLength(0);
		expect(comprobantes[0].slice(237, 254)).toBe('00000000000000000');
	});

	it('reparte el neto entre alícuotas sin perder centavos', () => {
		const filas = alicuotasCompra({ ...compra, neto_gravado: 3000.01, iva_21: 420, iva_105: 105 });
		expect(filas.map((f) => f.base)).toEqual([2000.01, 1000]);
	});
});

describe('SICORE', () => {
	it('arma la retención de Ganancias con el largo del diseño', () => {
		const linea = lineaSicore({
			fecha,
			orden_pago: 17,
			total_orden: 71117.55,
			regimen: '78',
			base: 59725,
			importe: 1149.7,
			inscripto: true,
			cuit: '27-27202220-3'
		});
		expect(linea).toHaveLength(145);
		expect(linea.slice(0, 12)).toBe('0603/12/2026');
		expect(linea.slice(44, 52)).toBe('02170781');
		expect(linea.slice(79, 93)).toBe('00000001149,70');
	});
});

describe('crédito fiscal', () => {
	it('solo lo dan los comprobantes que discriminan IVA', () => {
		expect(creditoFiscal({ ...compra, iva_105: 50.5 })).toBe(2150.5);
		expect(creditoFiscal({ ...compra, tipo: 'FC' })).toBe(0);
	});

	it('informa alícuota cero cuando hay neto sin IVA', () => {
		expect(alicuotasCompra({ ...compra, iva_21: 0 })).toEqual([
			{ alicuota: '0', base: 10000, iva: 0 }
		]);
	});
});
