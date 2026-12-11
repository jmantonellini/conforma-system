export const ESTADOS_ORDEN_COMPRA = [
	'borrador',
	'enviada',
	'parcial',
	'recibida',
	'cancelada'
] as const;
export type EstadoOrdenCompra = (typeof ESTADOS_ORDEN_COMPRA)[number];

export const ESTADO_ORDEN_COMPRA: Record<EstadoOrdenCompra, { nombre: string; color: string }> = {
	borrador: { nombre: 'Borrador', color: 'neutral' },
	enviada: { nombre: 'Enviada', color: 'info' },
	parcial: { nombre: 'Recibida en parte', color: 'warning' },
	recibida: { nombre: 'Recibida', color: 'success' },
	cancelada: { nombre: 'Cancelada', color: 'error' }
};

export const ESTADOS_ABIERTOS: readonly EstadoOrdenCompra[] = ['borrador', 'enviada', 'parcial'];
export const ESTADOS_EDITABLES: readonly EstadoOrdenCompra[] = ['borrador', 'enviada'];

export const formatearOrdenCompra = (numero: number) => `OC-${String(numero).padStart(5, '0')}`;

export const ORDEN_ORDENES_COMPRA = [
	'numero',
	'fecha',
	'proveedor',
	'entrega',
	'estado',
	'total'
] as const;
export type OrdenOrdenesCompra = (typeof ORDEN_ORDENES_COMPRA)[number];

export const FILTRO_ENTREGA_COMPRA = [
	{ valor: 'atrasadas', etiqueta: 'Atrasadas' },
	{ valor: 'proximas', etiqueta: 'Próximos 7 días' },
	{ valor: 'sin_fecha', etiqueta: 'Sin fecha' }
] as const;
export const ENTREGAS_COMPRA = FILTRO_ENTREGA_COMPRA.map((filtro) => filtro.valor);
export type EntregaCompra = (typeof FILTRO_ENTREGA_COMPRA)[number]['valor'];

export const SIN_RESPONSABLE = 'ninguno';

export function estadoSegunRecepcion(lineas: { cantidad: number; cantidad_recibida: number }[]) {
	const recibido = lineas.some((linea) => linea.cantidad_recibida > 0);
	const completo = lineas.every((linea) => linea.cantidad_recibida >= linea.cantidad - 1e-9);
	return completo ? 'recibida' : recibido ? 'parcial' : null;
}
