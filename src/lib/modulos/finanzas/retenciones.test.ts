import { describe, expect, it } from 'vitest';
import { aplicarEscala, baseSinIva, calcularRetencionGanancias, type Regimen } from './retenciones';

const bienes: Regimen = {
	codigo: '78',
	descripcion: 'Bienes',
	minimo_no_sujeto: 224000,
	alicuota_inscripto: 2,
	alicuota_no_inscripto: 10,
	escala: null,
	minimo_retencion: 240
};

const honorarios: Regimen = {
	...bienes,
	codigo: '116',
	minimo_no_sujeto: 160000,
	escala: [
		{ desde: 0, hasta: 8000, fijo: 0, porcentaje: 5 },
		{ desde: 8000, hasta: 16000, fijo: 400, porcentaje: 9 },
		{ desde: 16000, hasta: null, fijo: 1120, porcentaje: 12 }
	]
};

const base = {
	regimen: bienes,
	condicion: 'responsable_inscripto' as const,
	excluido: false,
	acumuladoMes: 0,
	retenidoMes: 0
};

describe('calcularRetencionGanancias', () => {
	it('retiene el 2% sobre lo que excede el mínimo no sujeto', () => {
		const resultado = calcularRetencionGanancias({ ...base, base: 500000 });
		expect(resultado.sujeto).toBe(276000);
		expect(resultado.importe).toBe(5520);
	});

	it('acumula los pagos del mes y descuenta lo ya retenido', () => {
		const resultado = calcularRetencionGanancias({
			...base,
			base: 100000,
			acumuladoMes: 500000,
			retenidoMes: 5520
		});
		expect(resultado.sujeto).toBe(376000);
		expect(resultado.importe).toBe(2000);
	});

	it('no retiene si no supera el mínimo no sujeto', () => {
		const resultado = calcularRetencionGanancias({ ...base, base: 200000 });
		expect(resultado.importe).toBe(0);
		expect(resultado.motivo).toMatch(/mínimo no sujeto/);
	});

	it('no retiene si la retención es menor al mínimo de retención', () => {
		const resultado = calcularRetencionGanancias({ ...base, base: 230000 });
		expect(resultado.importe).toBe(0);
		expect(resultado.motivo).toMatch(/menor al mínimo/);
	});

	it('a los no inscriptos les aplica la alícuota completa sin mínimo', () => {
		const resultado = calcularRetencionGanancias({
			...base,
			condicion: 'no_inscripto',
			base: 50000
		});
		expect(resultado.importe).toBe(5000);
	});

	it('no retiene a monotributistas ni excluidos', () => {
		expect(
			calcularRetencionGanancias({ ...base, condicion: 'monotributo', base: 900000 }).importe
		).toBe(0);
		expect(calcularRetencionGanancias({ ...base, excluido: true, base: 900000 }).importe).toBe(0);
	});

	it('aplica la escala en los regímenes que la usan', () => {
		const resultado = calcularRetencionGanancias({ ...base, regimen: honorarios, base: 180000 });
		expect(resultado.sujeto).toBe(20000);
		expect(resultado.importe).toBe(1600);
	});
});

describe('aplicarEscala', () => {
	it('usa el fijo y el porcentaje del tramo', () => {
		expect(aplicarEscala(12000, honorarios.escala!)).toBe(760);
		expect(aplicarEscala(0, honorarios.escala!)).toBe(0);
	});
});

describe('baseSinIva', () => {
	it('devuelve la proporción neta del comprobante', () => {
		expect(baseSinIva({ total: 121, neto_gravado: 100, no_gravado: 0, exento: 0 })).toBeCloseTo(
			100 / 121
		);
		expect(baseSinIva({ total: 100, neto_gravado: 0, no_gravado: 0, exento: 0 })).toBe(1);
	});
});
