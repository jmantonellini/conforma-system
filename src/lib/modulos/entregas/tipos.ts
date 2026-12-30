export const ESTADOS_ENTREGA = [
	'por_preparar',
	'preparada',
	'en_vehiculo',
	'entregada',
	'anulada'
] as const;
export type EstadoEntrega = (typeof ESTADOS_ENTREGA)[number];

export const ESTADO_ENTREGA: Record<EstadoEntrega, { nombre: string; color: string }> = {
	por_preparar: { nombre: 'Por preparar', color: 'warning' },
	preparada: { nombre: 'Preparada', color: 'info' },
	en_vehiculo: { nombre: 'En vehículo', color: 'primary' },
	entregada: { nombre: 'Entregada', color: 'success' },
	anulada: { nombre: 'Anulada', color: 'error' }
};

export const ESTADOS_ENTREGA_ABIERTOS = ['por_preparar', 'preparada', 'en_vehiculo'] as const;

export const estaAbierta = (estado: EstadoEntrega) =>
	(ESTADOS_ENTREGA_ABIERTOS as readonly EstadoEntrega[]).includes(estado);

const DESDE = {
	editar: ['por_preparar'],
	preparar: ['por_preparar'],
	cargar: ['preparada'],
	entregar: ['preparada', 'en_vehiculo'],
	reabrir: ['preparada'],
	anular: ['por_preparar', 'preparada', 'en_vehiculo', 'entregada'],
	eliminar: ['por_preparar']
} as const satisfies Record<string, readonly EstadoEntrega[]>;
export type AccionEntrega = keyof typeof DESDE;

export const admiteAccion = (estado: EstadoEntrega, accion: AccionEntrega) =>
	(DESDE[accion] as readonly EstadoEntrega[]).includes(estado);

export const fechaDeEntrega = (informada: Date, creada: Date, ahora = new Date()) =>
	new Date(Math.min(Math.max(informada.getTime(), creada.getTime()), ahora.getTime()));

export const FOTOS_POR_ENTREGA = 4;

export const formatearOrdenEntrega = (numero: number) => `OE-${String(numero).padStart(5, '0')}`;

export const ORDEN_ORDENES_ENTREGA = [
	'numero',
	'fecha',
	'lugar',
	'cliente',
	'entrega',
	'estado'
] as const;
export type OrdenOrdenesEntrega = (typeof ORDEN_ORDENES_ENTREGA)[number];
