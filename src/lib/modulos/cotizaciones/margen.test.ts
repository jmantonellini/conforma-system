import { describe, expect, it } from 'vitest';
import {
	insumosDuplicados,
	repartirVenta,
	resumirMargen,
	ventaParaMargen,
	ventaParaNeto
} from './margen';

const linea = (cambios: Record<string, unknown> = {}) => ({
	tipo: 'concepto' as 'concepto' | 'producto' | 'insumo',
	cantidad: 1,
	visible_cliente: true,
	bloqueo: null as string | null,
	precio_unitario: 0,
	precio_lista_unitario: 0,
	precio_minimo_unitario: 0,
	costo_materiales: 0,
	...cambios
});
const interna = (costo: number) =>
	linea({
		tipo: 'insumo',
		visible_cliente: false,
		costo_materiales: costo,
		precio_unitario: costo
	});
const bruto = (lineas: ReturnType<typeof linea>[]) =>
	lineas
		.filter((item) => item.visible_cliente)
		.reduce((suma, item) => suma + item.cantidad * item.precio_unitario, 0);

describe('margen de la cotización', () => {
	it('calcula el precio de un trabajo con sus materiales adentro', () => {
		const { lineas } = repartirVenta(
			[linea({ costo_materiales: 19.26, precio_unitario: 19.26 })],
			ventaParaMargen(19.26, 35, 0)
		);
		expect(lineas[0].precio_unitario).toBe(29.63);
		expect(resumirMargen(lineas, 29.63)).toMatchObject({ ganancia: 10.37, faltante: 0 });
	});

	it('detecta cuánto falta cuando los materiales se cargaron dos veces', () => {
		const lineas = [
			linea({ costo_materiales: 19.26, precio_unitario: 19.26 }),
			interna(7.21),
			interna(11.75),
			interna(0.3)
		];
		expect(resumirMargen(lineas, 19.26)).toMatchObject({ costo: 38.52, faltante: 19.26 });
	});

	it('carga el costo de los insumos internos en el trabajo visible', () => {
		const inicial = [linea(), interna(100), interna(30)];
		const { lineas } = repartirVenta(inicial, ventaParaMargen(130, 35, 0));
		expect(lineas[0].precio_unitario).toBe(200);
		expect(lineas[1].precio_unitario).toBe(100);
		expect(resumirMargen(lineas, 200).margen).toBeCloseTo(35, 5);
	});

	it('respeta el descuento general', () => {
		const { lineas } = repartirVenta(
			[linea({ costo_materiales: 65 })],
			ventaParaMargen(65, 35, 10)
		);
		expect(resumirMargen(lineas, bruto(lineas) * 0.9).margen).toBeCloseTo(35, 1);
	});

	it('no toca las líneas sin costo y las deja fuera del margen', () => {
		const inicial = [linea({ costo_materiales: 65 }), linea({ precio_unitario: 500 })];
		const { lineas } = repartirVenta(inicial, ventaParaMargen(65, 35, 0));
		expect(lineas.map((item) => item.precio_unitario)).toEqual([100, 500]);
		const resumen = resumirMargen(lineas, 600);
		expect(resumen).toMatchObject({ ganancia: 35, sinCosto: 1, ventaOtras: 500 });
		expect(resumen.margen).toBeCloseTo(35, 5);
	});

	it('fija el precio total y recalcula el margen', () => {
		const inicial = [linea({ costo_materiales: 50 }), linea({ precio_unitario: 100 })];
		const { lineas } = repartirVenta(inicial, ventaParaNeto(inicial, 300, 0));
		expect(lineas.map((item) => item.precio_unitario)).toEqual([200, 100]);
		expect(resumirMargen(lineas, 300).margen).toBeCloseTo(75, 5);
	});

	it('no baja del precio mínimo ni cambia líneas fijas', () => {
		const inicial = [
			linea({ tipo: 'producto', costo_materiales: 50, precio_minimo_unitario: 120 }),
			linea({ costo_materiales: 50, precio_unitario: 80, bloqueo: 'En producción' })
		];
		const { lineas, limitada } = repartirVenta(inicial, 110);
		expect(lineas.map((item) => item.precio_unitario)).toEqual([120, 80]);
		expect(limitada).toBe(true);
	});

	it('no inventa margen cuando no hay costo cargado', () => {
		expect(resumirMargen([linea({ precio_unitario: 500 })], 500)).toMatchObject({
			costo: 0,
			margen: null,
			sinCosto: 0
		});
	});

	it('encuentra los insumos que se suman dos veces', () => {
		const materiales = [{ insumo_id: 61, nombre: 'Abrazadera', cantidad: 1 }];
		const base = { insumo_id: undefined, insumos_snapshot: [] };
		const duplicados = insumosDuplicados([
			{ ...base, tipo: 'concepto', visible_cliente: true, insumos_snapshot: materiales },
			{ ...base, tipo: 'insumo', visible_cliente: false, insumo_id: 61 },
			{ ...base, tipo: 'insumo', visible_cliente: false, insumo_id: 68 }
		]);
		expect([...duplicados]).toEqual([61]);
	});
});
