import { describe, expect, it } from 'vitest';
import {
	ordenarPlan,
	ordenNuevaCuenta,
	ROLES_CONTABLES,
	armarRenglones,
	compararAsientos,
	partidasCompra,
	partidasMovimiento,
	partidasPago,
	partidasRecibo,
	partidasRechazo,
	partidasVenta,
	sumasYSaldos,
	type Asiento,
	type CompraContable,
	type Cuentas,
	type MedioContable,
	type MovimientoContable
} from './contabilidad';
import { PLAN_BASICO } from './plan-basico';

const cuentas: Cuentas = {
	proveedores: 94,
	deudores: 21,
	ventas: 169,
	iva_debito: 110,
	iva_credito: 27,
	percepcion_iva: 29,
	percepcion_iibb: 38,
	otros_impuestos: 209,
	retencion_practicada: 24,
	retencion_iva: 28,
	valores: 14,
	valores_electronicos: 248,
	gastos_bancarios: 221,
	costo_cheques: 225,
	ajustes: 174,
	saldo_inicial: 7
};

const compra: CompraContable = {
	credito: false,
	total: 34085.7,
	cambio: 1,
	iva: 5915.7,
	percepcion_iva: 0,
	percepcion_iibb: 0,
	otros_impuestos: 0,
	neto: 28170,
	imputaciones: [{ cuenta_id: 233, importe: 28170 }]
};

const medio = (datos: Partial<MedioContable>): MedioContable => ({
	tipo: 'transferencia',
	importe: 0,
	cuenta_contable_id: 16,
	cuenta_nombre: 'Banco',
	electronico: false,
	impuesto: null,
	...datos
});

const movimiento = (datos: Partial<MovimientoContable>): MovimientoContable => ({
	tipo: 'egreso',
	importe: -100,
	cuenta_contable_id: 16,
	cuenta_nombre: 'Banco',
	contracuenta_id: null,
	saldo_inicial: false,
	electronico: false,
	con_cheque: false,
	destino: null,
	...datos
});

describe('asientos de compras', () => {
	it('arma el mismo asiento que Manager', () => {
		const { renglones, problemas } = armarRenglones(partidasCompra(compra, cuentas), cuentas);
		expect(renglones).toEqual([
			{ cuenta_id: 233, debe: 28170, haber: 0 },
			{ cuenta_id: 27, debe: 5915.7, haber: 0 },
			{ cuenta_id: 94, debe: 0, haber: 34085.7 }
		]);
		expect(problemas).toEqual([]);
	});

	it('invierte las notas de crédito y convierte los dólares', () => {
		const { renglones } = armarRenglones(
			partidasCompra({ ...compra, credito: true, cambio: 10 }, cuentas),
			cuentas
		);
		expect(renglones[0]).toEqual({ cuenta_id: 94, debe: 340857, haber: 0 });
		expect(renglones[1]).toEqual({ cuenta_id: 233, debe: 0, haber: 281700 });
	});

	it('avisa cuando falta imputar una parte', () => {
		const { renglones, problemas } = armarRenglones(
			partidasCompra({ ...compra, imputaciones: [{ cuenta_id: 233, importe: 20000 }] }, cuentas),
			cuentas
		);
		expect(renglones).toContainEqual({
			cuenta_id: null,
			debe: 8170,
			haber: 0,
			falta: 'cuenta de la compra'
		});
		expect(problemas).toEqual(['Falta la cuenta: cuenta de la compra']);
	});

	it('absorbe los centavos y denuncia las diferencias grandes', () => {
		const centavos = armarRenglones(
			partidasCompra({ ...compra, total: 34085.75 }, cuentas),
			cuentas
		);
		expect(centavos.renglones).toContainEqual({ cuenta_id: 174, debe: 0.05, haber: 0 });
		const grande = armarRenglones(partidasCompra({ ...compra, total: 35000 }, cuentas), cuentas);
		expect(grande.problemas).toEqual(['El debe y el haber no coinciden']);
	});
});

describe('asientos de ventas, pagos y cobranzas', () => {
	it('registra la venta', () => {
		const { renglones } = armarRenglones(
			partidasVenta({ credito: false, total: 1210, iva: 210 }, cuentas),
			cuentas
		);
		expect(renglones).toEqual([
			{ cuenta_id: 21, debe: 1210, haber: 0 },
			{ cuenta_id: 169, debe: 0, haber: 1000 },
			{ cuenta_id: 110, debe: 0, haber: 210 }
		]);
	});

	it('separa bancos, cheques y retenciones de un pago', () => {
		const { renglones, problemas } = armarRenglones(
			partidasPago(
				{
					total: 1000,
					cambio: 1,
					medios: [
						medio({ importe: 600 }),
						medio({ tipo: 'cheque_propio', importe: 200 }),
						medio({ tipo: 'cheque_tercero', importe: 150, electronico: true }),
						medio({ tipo: 'retencion', importe: 50 })
					]
				},
				cuentas
			),
			cuentas
		);
		expect(renglones).toEqual([
			{ cuenta_id: 94, debe: 1000, haber: 0 },
			{ cuenta_id: 16, debe: 0, haber: 800 },
			{ cuenta_id: 248, debe: 0, haber: 150 },
			{ cuenta_id: 24, debe: 0, haber: 50 }
		]);
		expect(problemas).toEqual([]);
	});

	it('manda cada retención del cliente a su cuenta', () => {
		const { renglones } = armarRenglones(
			partidasRecibo(
				{
					total: 500,
					cambio: 1,
					ajuste: false,
					medios: [
						medio({ tipo: 'cheque', importe: 450 }),
						medio({ tipo: 'retencion', impuesto: 'iva', importe: 50 })
					]
				},
				cuentas
			),
			cuentas
		);
		expect(renglones).toEqual([
			{ cuenta_id: 14, debe: 450, haber: 0 },
			{ cuenta_id: 28, debe: 50, haber: 0 },
			{ cuenta_id: 21, debe: 0, haber: 500 }
		]);
	});
});

describe('asientos de tesorería', () => {
	it('usa la cuenta elegida, el destino o la cuenta automática', () => {
		const contra = (datos: Partial<MovimientoContable>) =>
			partidasMovimiento(movimiento(datos), cuentas)[1].cuenta;
		expect(contra({ contracuenta_id: 206 })).toBe(206);
		expect(contra({ tipo: 'gasto_bancario' })).toBe(221);
		expect(contra({ tipo: 'gasto_bancario', con_cheque: true })).toBe(225);
		expect(contra({ tipo: 'ajuste', saldo_inicial: true })).toBe(7);
		expect(contra({ tipo: 'deposito_cheque', importe: 100 })).toBe(14);
		expect(
			contra({ tipo: 'transferencia', destino: { cuenta_contable_id: 12, cuenta_nombre: 'Caja' } })
		).toBe(12);
		expect(contra({})).toBeNull();
	});
});

describe('sumas y saldos', () => {
	it('acumula por cuenta y cierra en cero', () => {
		const asiento = {
			renglones: armarRenglones(partidasCompra(compra, cuentas), cuentas).renglones
		} as Asiento;
		const saldos = sumasYSaldos([asiento, asiento]);
		expect(saldos.find((s) => s.cuenta_id === 94)?.saldo).toBe(-68171.4);
		expect(saldos.reduce((s, c) => s + c.saldo, 0)).toBeCloseTo(0);
	});
});

describe('plan básico', () => {
	it('cubre todas las cuentas automáticas y lista cada grupo antes que sus cuentas', () => {
		const codigos = PLAN_BASICO.map((c) => c.codigo);
		const grupos = new Set(PLAN_BASICO.map((c) => c.padre));
		expect(new Set(codigos).size).toBe(codigos.length);
		expect(PLAN_BASICO.flatMap((c) => c.roles ?? []).sort()).toEqual([...ROLES_CONTABLES].sort());
		PLAN_BASICO.forEach((c, i) => {
			if (c.padre) expect(codigos.slice(0, i)).toContain(c.padre);
			if (grupos.has(c.codigo)) expect(c.roles).toBeUndefined();
		});
	});
});

describe('orden del plan de cuentas', () => {
	it('arma el árbol y deja las cuentas nuevas al final de su grupo', () => {
		const plan = ordenarPlan([
			{ id: 1, padre_id: null, orden: '1100000000', codigo: '000008' },
			{ id: 4, padre_id: 1, orden: ordenNuevaCuenta('000261'), codigo: '000261' },
			{ id: 3, padre_id: 1, orden: '1104000000', codigo: '000019' },
			{ id: 2, padre_id: 1, orden: '1101000000', codigo: '000009' },
			{ id: 5, padre_id: 2, orden: '1101010000', codigo: '000010' },
			{ id: 6, padre_id: 99, orden: '9', codigo: '000999' }
		]);
		expect(plan.map((c) => [c.codigo, c.nivel])).toEqual([
			['000008', 0],
			['000009', 1],
			['000010', 2],
			['000019', 1],
			['000261', 1],
			['000999', 0]
		]);
	});
});

describe('casos especiales de asientos', () => {
	it('la nota de crédito de venta invierte los lados', () => {
		const { renglones } = armarRenglones(
			partidasVenta({ credito: true, total: 121, iva: 21 }, cuentas),
			cuentas
		);
		expect(renglones).toEqual([
			{ cuenta_id: 169, debe: 100, haber: 0 },
			{ cuenta_id: 110, debe: 21, haber: 0 },
			{ cuenta_id: 21, debe: 0, haber: 121 }
		]);
	});

	it('un recibo de ajuste va entero a ajustes', () => {
		const { renglones } = armarRenglones(
			partidasRecibo(
				{ total: 80, cambio: 1, ajuste: true, medios: [medio({ importe: 80 })] },
				cuentas
			),
			cuentas
		);
		expect(renglones).toEqual([
			{ cuenta_id: 174, debe: 80, haber: 0 },
			{ cuenta_id: 21, debe: 0, haber: 80 }
		]);
	});

	it('el cheque rechazado sale de la cartera y avisa si falta su cuenta', () => {
		const { renglones, problemas } = armarRenglones(
			partidasRechazo({ importe: 500, electronico: true }, cuentas),
			cuentas
		);
		expect(renglones).toEqual([
			{ cuenta_id: null, debe: 500, haber: 0, falta: 'Cheques rechazados' },
			{ cuenta_id: 248, debe: 0, haber: 500 }
		]);
		expect(problemas).toEqual(['Falta la cuenta: Cheques rechazados']);
	});
});

describe('orden de los asientos', () => {
	it('ordena por fecha, libro y clave con los números por valor', () => {
		const asiento = (clave: string, libro: Asiento['libro'], dia: number) =>
			({ clave, libro, fecha: new Date(2026, 0, dia) }) as Asiento;
		const ordenados = [
			asiento('rechazo-1', 'tesoreria', 1),
			asiento('compra-10', 'compras', 2),
			asiento('compra-9', 'compras', 2),
			asiento('venta-1', 'ventas', 1),
			asiento('movimiento-100', 'tesoreria', 1),
			asiento('compra-1000', 'compras', 2),
			asiento('pago-2', 'pagos', 1),
			asiento('compra-1', 'compras', 3)
		].sort(compararAsientos);
		expect(ordenados.map((a) => a.clave)).toEqual([
			'pago-2',
			'venta-1',
			'movimiento-100',
			'rechazo-1',
			'compra-9',
			'compra-10',
			'compra-1000',
			'compra-1'
		]);
	});
});
