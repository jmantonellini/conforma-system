export const MARGEN_MAX_PORCENTAJE = 99.99;

export function redondearPrecio(valor: number) {
	return Number(valor.toFixed(2));
}

export function parsearNumeroDecimal(valor: string): number | null {
	const texto = valor.trim();
	if (!texto) return null;

	const normalizado = texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto;
	const numero = Number(normalizado);
	return Number.isFinite(numero) ? numero : null;
}

export function normalizarPrecioPendiente(
	valor: string | number | null | undefined,
	minimo = 0
): number {
	if (valor === null || valor === undefined || valor === '') {
		return redondearPrecio(Math.max(minimo, 0));
	}

	const numero = typeof valor === 'number' ? valor : parsearNumeroDecimal(String(valor));
	if (numero === null || !Number.isFinite(numero)) {
		return redondearPrecio(Math.max(minimo, 0));
	}

	return redondearPrecio(Math.max(numero, Math.max(minimo, 0)));
}

const formatoDosDecimales = new Intl.NumberFormat('es-AR', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

export function formatearDosDecimales(valor: number | null | undefined) {
	return formatoDosDecimales.format(Number(valor ?? 0));
}

export const formatearMoneda = (valor: number | null | undefined, moneda: 'USD' | 'ARS' = 'USD') =>
	`${moneda === 'ARS' ? '$' : 'US$'} ${formatearDosDecimales(valor)}`;

export function calcularIva21(base: number) {
	return redondearPrecio(base * 0.21);
}

export function calcularCostoComposicion(
	materiales: readonly { cantidad: number; costo_unitario?: number | null }[]
) {
	return redondearPrecio(
		materiales.reduce(
			(total, material) => total + material.cantidad * (material.costo_unitario ?? 0),
			0
		)
	);
}

export function ajustarPrecioPorCambioDeCosto(
	precioUnitario: number,
	costoAnterior: number,
	costoNuevo: number
) {
	return redondearPrecio(Math.max(precioUnitario + costoNuevo - costoAnterior, 0));
}

export function precioNetoCubreCosto(precioNeto: number, costoMateriales: number) {
	return redondearPrecio(precioNeto) >= redondearPrecio(costoMateriales);
}

export function calcularPrecioVenta(costo: number, margenPorcentaje: number) {
	if (!Number.isFinite(costo) || costo < 0) throw new Error('El costo debe ser un número positivo');
	if (
		!Number.isFinite(margenPorcentaje) ||
		margenPorcentaje < 0 ||
		margenPorcentaje > MARGEN_MAX_PORCENTAJE
	) {
		throw new Error(`El margen debe estar entre 0 y ${MARGEN_MAX_PORCENTAJE}%`);
	}
	return redondearPrecio(costo / (1 - margenPorcentaje / 100));
}

export function margenDeLinea(precio: number, costo: number) {
	return precio > 0 ? redondearPrecio(((precio - costo) / precio) * 100) : 0;
}

export function calcularMargenDesdePrecio(costo: number, precio: number): number | null {
	if (!Number.isFinite(costo) || !Number.isFinite(precio) || costo <= 0 || precio <= 0) return null;
	const margen = Number(((1 - costo / precio) * 100).toFixed(4));
	return margen >= 0 && margen <= MARGEN_MAX_PORCENTAJE ? margen : null;
}

export function calcularPrecioConDescuento(
	precioLista: number,
	descuentoPorcentaje: number,
	justificacion?: string
) {
	if (!Number.isFinite(precioLista) || precioLista < 0) {
		throw new Error('El precio de lista debe ser un número positivo');
	}
	if (
		!Number.isFinite(descuentoPorcentaje) ||
		descuentoPorcentaje < 0 ||
		descuentoPorcentaje >= 100
	) {
		throw new Error('El descuento debe estar entre 0 y 99.99%');
	}
	if (descuentoPorcentaje > 0 && !justificacion?.trim()) {
		throw new Error('Indicá el motivo del descuento');
	}
	return redondearPrecio(precioLista * (1 - descuentoPorcentaje / 100));
}

export function precioDeLista(
	costo: number,
	margenPorcentaje: number,
	precioManual: number | null | undefined
) {
	if (costo > 0) return calcularPrecioVenta(costo, margenPorcentaje);
	return redondearPrecio(precioManual ?? 0);
}
