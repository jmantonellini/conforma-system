import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { firmaWebhookValida } from './mercadopago';

const secreto = 'secreto-de-prueba';
const ts = 1_796_900_000;
const ahora = ts * 1000 + 5_000;
const margen = { ahora, segundos: 600 };
const firmar = (manifiesto: string) =>
	createHmac('sha256', secreto).update(manifiesto).digest('hex');

describe('firmaWebhookValida', () => {
	it('acepta una firma armada como en el SDK oficial', () => {
		const v1 = firmar(`id:abc123;request-id:req-1;ts:${ts};`);
		expect(
			firmaWebhookValida(
				{ firma: `ts=${ts},v1=${v1}`, requestId: 'req-1', dataId: 'abc123', secreto },
				margen
			)
		).toBe(true);
	});

	it('omite las partes que faltan en el manifiesto', () => {
		const v1 = firmar(`id:99;ts:${ts};`);
		expect(
			firmaWebhookValida(
				{ firma: `ts=${ts}, v1=${v1}`, requestId: null, dataId: '99', secreto },
				margen
			)
		).toBe(true);
	});

	it('rechaza firma alterada, sin encabezado o vencida', () => {
		const v1 = firmar(`id:99;ts:${ts};`);
		const base = { requestId: null, dataId: '99', secreto };
		expect(firmaWebhookValida({ ...base, dataId: '100', firma: `ts=${ts},v1=${v1}` }, margen)).toBe(
			false
		);
		expect(firmaWebhookValida({ ...base, firma: null }, margen)).toBe(false);
		expect(firmaWebhookValida({ ...base, firma: `v1=${v1}` }, margen)).toBe(false);
		expect(
			firmaWebhookValida(
				{ ...base, firma: `ts=${ts},v1=${v1}` },
				{ ahora: ahora + 3_600_000, segundos: 600 }
			)
		).toBe(false);
	});
});
