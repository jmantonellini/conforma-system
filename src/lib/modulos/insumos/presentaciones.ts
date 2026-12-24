import type { Moneda } from '#lib/utils/moneda.ts';

const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4 });

export const enUnidadBase = (cantidad: number, factor: number) =>
	Number((cantidad * factor).toFixed(4));

export const textoEquivalencia = (cantidad: number, factor: number, unidad: string) =>
	`= ${formato.format(enUnidadBase(cantidad, factor))} ${unidad}`;

export const textoPresentacion = (cantidad: number, nombre: string) =>
	`${formato.format(cantidad)} × ${nombre}`;

export const costoConFlete = (costo: number, flete = 0) => costo * (1 + flete / 100);

export function convertirPrecio(
	precio: number,
	desde: Moneda,
	hacia: Moneda,
	tipoCambio: number | null | undefined
) {
	if (desde === hacia) return precio;
	if (!tipoCambio) return null;
	return desde === 'USD' ? precio * tipoCambio : precio / tipoCambio;
}

export function costoDesdeCompra(compra: {
	precio: number;
	factor: number;
	moneda: Moneda;
	tipoCambio: number | null | undefined;
	flete: number;
}) {
	const enDolares = convertirPrecio(compra.precio, compra.moneda, 'USD', compra.tipoCambio);
	return enDolares === null ? null : costoConFlete(enDolares / compra.factor, compra.flete);
}
