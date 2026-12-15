import type { LineaEdicion } from '#lib/modulos/cotizaciones/tipos.ts';
import { calcularCostoComposicion, redondearPrecio } from '#lib/utils/precios.ts';

export const MARGEN_SUGERIDO = 35;

type LineaMargen = Pick<
	LineaEdicion,
	| 'tipo'
	| 'cantidad'
	| 'visible_cliente'
	| 'bloqueo'
	| 'precio_unitario'
	| 'precio_lista_unitario'
	| 'precio_minimo_unitario'
	| 'costo_materiales'
>;

const sumarVenta = (lineas: LineaMargen[]) =>
	lineas.reduce((suma, linea) => suma + linea.cantidad * linea.precio_unitario, 0);

function agrupar<T extends LineaMargen>(lineas: T[]) {
	const visibles = lineas.filter((linea) => linea.visible_cliente);
	const conCosto = visibles.filter((linea) => linea.costo_materiales > 0);
	const grupo = conCosto.length ? conCosto : visibles;
	return { visibles, grupo, otras: visibles.filter((linea) => !grupo.includes(linea)) };
}

export function resumirMargen(lineas: LineaMargen[], neto: number) {
	const { visibles, grupo, otras } = agrupar(lineas);
	const costo = calcularCostoComposicion(
		lineas.map((linea) => ({ cantidad: linea.cantidad, costo_unitario: linea.costo_materiales }))
	);
	const bruto = sumarVenta(visibles);
	const ventaOtras = bruto > 0 ? redondearPrecio((neto * sumarVenta(otras)) / bruto) : 0;
	const venta = redondearPrecio(neto - ventaOtras);
	return {
		costo,
		ganancia: redondearPrecio(venta - costo),
		margen: costo > 0 && venta > 0 ? (1 - costo / venta) * 100 : null,
		faltante: visibles.length ? Math.max(redondearPrecio(costo - neto), 0) : 0,
		hayVisibles: visibles.length > 0,
		ajustable: grupo.some((linea) => !linea.bloqueo),
		sinCosto: otras.length,
		ventaOtras
	};
}

export function ventaParaMargen(costo: number, margen: number, descuento: number) {
	return costo / (1 - margen / 100) / (1 - descuento / 100);
}

export function ventaParaNeto(lineas: LineaMargen[], neto: number, descuento: number) {
	return neto / (1 - descuento / 100) - sumarVenta(agrupar(lineas).otras);
}

export function repartirVenta<T extends LineaMargen>(lineas: T[], venta: number) {
	const { grupo } = agrupar(lineas);
	const ajustables = grupo.filter((linea) => !linea.bloqueo);
	const fijas = sumarVenta(grupo.filter((linea) => linea.bloqueo));
	const objetivo = Math.max(venta - fijas, 0);
	const conCosto = ajustables.some((linea) => linea.costo_materiales > 0);
	const conPrecio = ajustables.some((linea) => linea.precio_unitario > 0);
	const peso = (linea: T) =>
		conCosto ? linea.costo_materiales : conPrecio ? linea.precio_unitario : 1;
	const total = ajustables.reduce((suma, linea) => suma + linea.cantidad * peso(linea), 0);
	if (!total) return { lineas, limitada: false };
	const resultado = lineas.map((linea) => {
		if (!ajustables.includes(linea)) return linea;
		const minimo = linea.tipo === 'concepto' ? 0 : linea.precio_minimo_unitario;
		const precio = redondearPrecio(Math.max((objetivo * peso(linea)) / total, minimo));
		return { ...linea, precio_unitario: precio, precio_lista_unitario: precio };
	});
	const tolerancia = ajustables.reduce((suma, linea) => suma + linea.cantidad * 0.005, 0.01);
	const lograda = sumarVenta(agrupar(resultado).grupo);
	return { lineas: resultado, limitada: lograda - venta > tolerancia };
}

export function insumosDuplicados(
	lineas: Pick<LineaEdicion, 'tipo' | 'visible_cliente' | 'insumo_id' | 'insumos_snapshot'>[]
) {
	const incluidos = new Set(
		lineas
			.filter((linea) => linea.tipo !== 'insumo')
			.flatMap((linea) => linea.insumos_snapshot.map((material) => Number(material.insumo_id)))
	);
	return new Set(
		lineas
			.filter((linea) => linea.tipo === 'insumo' && !linea.visible_cliente)
			.map((linea) => Number(linea.insumo_id))
			.filter((id) => id > 0 && incluidos.has(id))
	);
}
