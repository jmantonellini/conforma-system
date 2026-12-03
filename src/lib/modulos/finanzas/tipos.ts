export const TIPOS_CUENTA = ['caja', 'banco'] as const;
export type TipoCuenta = (typeof TIPOS_CUENTA)[number];

export const ETIQUETA_TIPO_CUENTA: Record<TipoCuenta, string> = {
	caja: 'Caja',
	banco: 'Banco'
};

export const TIPOS_MOVIMIENTO = [
	'cobranza',
	'pago',
	'deposito_cheque',
	'venta_cheque',
	'gasto_bancario',
	'transferencia',
	'ingreso',
	'egreso',
	'ajuste'
] as const;
export type TipoMovimiento = (typeof TIPOS_MOVIMIENTO)[number];

export const ETIQUETA_MOVIMIENTO: Record<TipoMovimiento, string> = {
	cobranza: 'Cobranza',
	pago: 'Pago a proveedor',
	deposito_cheque: 'Depósito de cheque',
	venta_cheque: 'Venta de cheque',
	gasto_bancario: 'Gasto bancario',
	transferencia: 'Transferencia entre cuentas',
	ingreso: 'Otro ingreso',
	egreso: 'Otro egreso',
	ajuste: 'Ajuste'
};

export const MOVIMIENTOS_MANUALES = ['ingreso', 'egreso', 'gasto_bancario', 'ajuste'] as const;

export const TIPOS_CHEQUE = ['tercero', 'propio'] as const;
export type TipoCheque = (typeof TIPOS_CHEQUE)[number];

export const ESTADOS_CHEQUE = [
	'en_cartera',
	'depositado',
	'acreditado',
	'vendido',
	'endosado',
	'rechazado',
	'emitido',
	'debitado',
	'anulado'
] as const;
export type EstadoCheque = (typeof ESTADOS_CHEQUE)[number];

export const ESTADO_CHEQUE: Record<EstadoCheque, { nombre: string; color: string }> = {
	en_cartera: { nombre: 'En cartera', color: 'info' },
	depositado: { nombre: 'Depositado', color: 'warning' },
	acreditado: { nombre: 'Acreditado', color: 'success' },
	vendido: { nombre: 'Vendido', color: 'success' },
	endosado: { nombre: 'Entregado a proveedor', color: 'neutral' },
	rechazado: { nombre: 'Rechazado', color: 'error' },
	emitido: { nombre: 'Emitido', color: 'warning' },
	debitado: { nombre: 'Debitado', color: 'success' },
	anulado: { nombre: 'Anulado', color: 'neutral' }
};

export const TIPOS_MEDIO = ['efectivo', 'transferencia', 'cheque', 'tarjeta', 'retencion'] as const;
export type TipoMedio = (typeof TIPOS_MEDIO)[number];

export const ETIQUETA_MEDIO: Record<TipoMedio, string> = {
	efectivo: 'Efectivo',
	transferencia: 'Transferencia',
	cheque: 'Cheque',
	tarjeta: 'Tarjeta',
	retencion: 'Retención'
};

export const IMPUESTOS_RETENCION = ['ganancias', 'iva', 'iibb', 'suss'] as const;
export type ImpuestoRetencion = (typeof IMPUESTOS_RETENCION)[number];

export const ETIQUETA_IMPUESTO: Record<ImpuestoRetencion, string> = {
	ganancias: 'Ganancias',
	iva: 'IVA',
	iibb: 'Ingresos Brutos',
	suss: 'SUSS'
};

export const formatearRecibo = (numero: number) => `RC-${String(numero).padStart(5, '0')}`;

export const CONDICIONES_IVA = [
	'responsable_inscripto',
	'monotributo',
	'exento',
	'no_inscripto',
	'consumidor_final'
] as const;
export type CondicionIva = (typeof CONDICIONES_IVA)[number];

export const ETIQUETA_CONDICION_IVA: Record<CondicionIva, string> = {
	responsable_inscripto: 'Responsable inscripto',
	monotributo: 'Monotributista',
	exento: 'Exento',
	no_inscripto: 'No inscripto en Ganancias',
	consumidor_final: 'Consumidor final'
};

export const TIPOS_COMPROBANTE_COMPRA = [
	'FA',
	'FB',
	'FC',
	'FM',
	'NCA',
	'NCB',
	'NCC',
	'NDA',
	'NDB',
	'NDC',
	'TK',
	'OTRO'
] as const;
export type TipoComprobanteCompra = (typeof TIPOS_COMPROBANTE_COMPRA)[number];

export const ETIQUETA_COMPROBANTE: Record<TipoComprobanteCompra, string> = {
	FA: 'Factura A',
	FB: 'Factura B',
	FC: 'Factura C',
	FM: 'Factura M',
	NCA: 'Nota de crédito A',
	NCB: 'Nota de crédito B',
	NCC: 'Nota de crédito C',
	NDA: 'Nota de débito A',
	NDB: 'Nota de débito B',
	NDC: 'Nota de débito C',
	TK: 'Ticket',
	OTRO: 'Otro comprobante'
};

export const esNotaCredito = (tipo: TipoComprobanteCompra) => tipo.startsWith('NC');
export const discriminaIva = (tipo: TipoComprobanteCompra) => /A$|M$/.test(tipo);

export const CATEGORIAS_COMPRA = [
	'materia_prima',
	'insumos',
	'servicios',
	'fletes',
	'mantenimiento',
	'servicios_publicos',
	'alquiler',
	'honorarios',
	'impuestos',
	'otros'
] as const;
export type CategoriaCompra = (typeof CATEGORIAS_COMPRA)[number];

export const ETIQUETA_CATEGORIA: Record<CategoriaCompra, string> = {
	materia_prima: 'Materia prima',
	insumos: 'Insumos y herramientas',
	servicios: 'Servicios de terceros',
	fletes: 'Fletes',
	mantenimiento: 'Mantenimiento',
	servicios_publicos: 'Luz, gas, agua, internet',
	alquiler: 'Alquiler',
	honorarios: 'Honorarios',
	impuestos: 'Impuestos y tasas',
	otros: 'Otros'
};

export const TIPOS_MEDIO_PAGO = [
	'efectivo',
	'transferencia',
	'cheque_tercero',
	'cheque_propio',
	'retencion'
] as const;
export type TipoMedioPago = (typeof TIPOS_MEDIO_PAGO)[number];

export const ETIQUETA_MEDIO_PAGO: Record<TipoMedioPago, string> = {
	efectivo: 'Efectivo',
	transferencia: 'Transferencia',
	cheque_tercero: 'Cheque de tercero',
	cheque_propio: 'Cheque propio',
	retencion: 'Retención de Ganancias'
};

export type TramoEscala = { desde: number; hasta: number | null; fijo: number; porcentaje: number };

export const formatearOrdenPago = (numero: number) => `OP-${String(numero).padStart(5, '0')}`;
export const formatearCertificado = (numero: number) => `CR-${String(numero).padStart(6, '0')}`;
export const formatearComprobante = (
	tipo: TipoComprobanteCompra,
	puntoVenta: number | null,
	numero: number | null
) => `${tipo} ${String(puntoVenta ?? 0).padStart(5, '0')}-${String(numero ?? 0).padStart(8, '0')}`;
