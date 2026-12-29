import { describe, expect, it } from 'vitest';
import { cobrables, imputacionesDe, repartir } from './cobrables';

const lista = cobrables(
	[{ id: 1, codigo: 'FA 1', fecha: new Date('2026-02-01'), saldo: 100 }],
	[{ id: 1, numero: 'P-1', fecha: new Date('2026-01-01'), moneda: 'USD', saldo: 50.5 }]
);

describe('cobrables', () => {
	it('mezcla facturas y pedidos del más antiguo al más nuevo', () => {
		expect(lista.map((c) => [c.clave, c.numero, c.moneda])).toEqual([
			['p1', 'P-1', 'USD'],
			['f1', 'FA 1', 'ARS']
		]);
	});

	it('reparte hasta agotar el monto y saltea lo que no se puede convertir', () => {
		expect(repartir(lista, 80, (c) => c.saldo)).toEqual({ p1: '50,50', f1: '29,50' });
		expect(repartir(lista, 50, (c) => c.saldo)).toEqual({ p1: '50,00' });
		expect(repartir(lista, 80, (c) => (c.factura ? c.saldo : null))).toEqual({ f1: '80,00' });
	});

	it('separa pedidos de facturas y descarta importes vacíos', () => {
		expect(imputacionesDe({ p1: '1.250,50', p2: '', f3: '10', f4: '0' })).toEqual({
			imputaciones: [{ pedido_id: 1, importe: 1250.5 }],
			facturas: [{ factura_id: 3, importe: 10 }]
		});
	});
});
