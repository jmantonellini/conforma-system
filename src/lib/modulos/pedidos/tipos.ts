export const PEDIDO_SLUG = {
	COMPLETADO: 'completado',
	EN_PRODUCCION: 'en_produccion',
	PENDIENTE: 'pendiente',
	PREPARANDO_MATERIAL: 'preparando_material',
	PAUSADO: 'pausado',
	ENTREGADO: 'entregado',
	CANCELADO: 'cancelado',
	DEMORADO: 'demorado'
} as const;

export const ESTADO_PAGO = Object.freeze({
	SIN_PAGAR: 'sin_pagar',
	ANTICIPO: 'anticipo',
	PARCIAL: 'parcial',
	PAGADO: 'pagado'
} as const);
export type EstadoPago = (typeof ESTADO_PAGO)[keyof typeof ESTADO_PAGO];

export const METODO_PAGO = Object.freeze({
	EFECTIVO: 'efectivo',
	TRANSFERENCIA: 'transferencia',
	CHEQUE: 'cheque',
	CUOTAS: 'cuotas'
} as const);
export type MetodoPago = (typeof METODO_PAGO)[keyof typeof METODO_PAGO];

export const TIPO_LOG_PEDIDO = Object.freeze({
	ESTADO: 'estado',
	PAGO: 'pago',
	ENVIO: 'envio',
	ENTREGA: 'entrega'
} as const);

export const ESTADO_ENVIO = Object.freeze({
	ENTREGADO: 'entregado'
} as const);

export const MOTIVOS_RETENCION_ENVIO = {
	confirmacion_cliente: 'Esperando confirmación del cliente',
	pago: 'Falta el pago o el anticipo',
	detalles: 'Faltan definir detalles',
	otro: 'Otro motivo'
} as const;
export type MotivoRetencionEnvio = keyof typeof MOTIVOS_RETENCION_ENVIO;

export const ORDEN_PEDIDOS = ['pedido', 'cliente', 'estado', 'total', 'entrega'] as const;
export type OrdenPedidos = (typeof ORDEN_PEDIDOS)[number];

export const FILTRO_ENTREGA_PEDIDOS = [
	{ valor: 'listos', etiqueta: 'Listos para enviar' },
	{ valor: 'retenidos', etiqueta: 'Envío retenido' },
	{ valor: 'atrasados', etiqueta: 'Atrasados' },
	{ valor: 'proximos', etiqueta: 'Próximos 7 días' },
	{ valor: 'sin_fecha', etiqueta: 'Sin fecha prometida' },
	{ valor: 'entregados', etiqueta: 'Entregados' }
] as const;
export type FiltroEntregaPedidos = (typeof FILTRO_ENTREGA_PEDIDOS)[number]['valor'];

export const FILTRO_COBRO_PEDIDOS = [
	{ valor: 'sin_cobrar', etiqueta: 'Sin cobrar' },
	{ valor: 'con_saldo', etiqueta: 'Con saldo pendiente' },
	{ valor: 'pagados', etiqueta: 'Pagados' }
] as const;
export type FiltroCobroPedidos = (typeof FILTRO_COBRO_PEDIDOS)[number]['valor'];
