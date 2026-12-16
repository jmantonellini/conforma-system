export const TIPOS_CUENTA = ['caja', 'banco', 'inversion'] as const;
export type TipoCuenta = (typeof TIPOS_CUENTA)[number];

export const ETIQUETA_TIPO_CUENTA: Record<TipoCuenta, string> = {
	caja: 'Caja',
	banco: 'Banco',
	inversion: 'Inversión'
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
	'caducado',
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
	caducado: { nombre: 'Caducado', color: 'error' },
	anulado: { nombre: 'Anulado', color: 'neutral' }
};

export const TIPOS_MEDIO = [
	'efectivo',
	'transferencia',
	'cheque',
	'tarjeta',
	'retencion',
	'ajuste'
] as const;
export type TipoMedio = (typeof TIPOS_MEDIO)[number];

export const ETIQUETA_MEDIO: Record<TipoMedio, string> = {
	efectivo: 'Efectivo',
	transferencia: 'Transferencia',
	cheque: 'Cheque',
	tarjeta: 'Tarjeta',
	retencion: 'Retención',
	ajuste: 'Ajuste de saldo'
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

export const TIPOS_FACTURA = [
	'FA',
	'FB',
	'NCA',
	'NCB',
	'NDA',
	'NDB',
	'FE',
	'NCE',
	'NDE',
	'FM',
	'NCM',
	'NDM',
	'FCEA',
	'NCCEA',
	'NDCEA',
	'DI'
] as const;
export type TipoFactura = (typeof TIPOS_FACTURA)[number];

export const ETIQUETA_FACTURA: Record<TipoFactura, string> = {
	FA: 'Factura A',
	FB: 'Factura B',
	NCA: 'Nota de crédito A',
	NCB: 'Nota de crédito B',
	NDA: 'Nota de débito A',
	NDB: 'Nota de débito B',
	FE: 'Factura E',
	NCE: 'Nota de crédito E',
	NDE: 'Nota de débito E',
	FM: 'Factura M',
	NCM: 'Nota de crédito M',
	NDM: 'Nota de débito M',
	FCEA: 'Factura de crédito MiPyME A',
	NCCEA: 'Nota de crédito MiPyME A',
	NDCEA: 'Nota de débito MiPyME A',
	DI: 'Débito interno'
};

export const CODIGO_ARCA_FACTURA: Record<TipoFactura, number> = {
	FA: 1,
	NDA: 2,
	NCA: 3,
	FB: 6,
	NDB: 7,
	NCB: 8,
	FE: 19,
	NDE: 20,
	NCE: 21,
	FM: 51,
	NDM: 52,
	NCM: 53,
	FCEA: 201,
	NDCEA: 202,
	NCCEA: 203,
	DI: 0
};

export const TIPOS_FACTURA_EMITIBLES: TipoFactura[] = ['FA', 'FB', 'NCA', 'NCB', 'NDA', 'NDB'];

export const letraFactura = (tipo: TipoFactura): 'A' | 'B' => (tipo.endsWith('A') ? 'A' : 'B');
export const claseFactura = (tipo: TipoFactura) =>
	tipo.startsWith('NC') ? 'credito' : tipo.startsWith('ND') || tipo === 'DI' ? 'debito' : 'factura';
export const tipoFactura = (clase: 'factura' | 'credito' | 'debito', letra: 'A' | 'B') =>
	`${clase === 'factura' ? 'F' : clase === 'credito' ? 'NC' : 'ND'}${letra}` as TipoFactura;

export const ESTADOS_FACTURA = ['pendiente', 'autorizada', 'rechazada'] as const;
export type EstadoFactura = (typeof ESTADOS_FACTURA)[number];

export const ESTADO_FACTURA: Record<EstadoFactura, { nombre: string; color: string }> = {
	pendiente: { nombre: 'Sin CAE', color: 'warning' },
	autorizada: { nombre: 'Autorizada', color: 'success' },
	rechazada: { nombre: 'Rechazada', color: 'error' }
};

export const ALICUOTAS = ['21', '10.5', '27', '0', 'exento', 'no_gravado'] as const;
export type Alicuota = (typeof ALICUOTAS)[number];

export const ETIQUETA_ALICUOTA: Record<Alicuota, string> = {
	'21': 'IVA 21%',
	'10.5': 'IVA 10,5%',
	'27': 'IVA 27%',
	'0': 'IVA 0%',
	exento: 'Exento',
	no_gravado: 'No gravado'
};

export const CONCEPTOS_FACTURA = [1, 2, 3] as const;
export type ConceptoFactura = (typeof CONCEPTOS_FACTURA)[number];

export const ETIQUETA_CONCEPTO: Record<ConceptoFactura, string> = {
	1: 'Productos',
	2: 'Servicios',
	3: 'Productos y servicios'
};

export const CONDICIONES_VENTA = [
	'cuenta_corriente',
	'contado',
	'transferencia',
	'cheque',
	'tarjeta',
	'otra'
] as const;
export type CondicionVenta = (typeof CONDICIONES_VENTA)[number];

export const ETIQUETA_CONDICION_VENTA: Record<CondicionVenta, string> = {
	cuenta_corriente: 'Cuenta corriente',
	contado: 'Contado',
	transferencia: 'Transferencia bancaria',
	cheque: 'Cheque',
	tarjeta: 'Tarjeta',
	otra: 'Otra'
};

export const CONDICION_IVA_ARCA: Record<CondicionIva, number> = {
	responsable_inscripto: 1,
	monotributo: 6,
	exento: 4,
	no_inscripto: 7,
	consumidor_final: 5
};

export const ETIQUETA_CONDICION_IVA_CLIENTE: Record<CondicionIva, string> = {
	responsable_inscripto: 'IVA Responsable inscripto',
	monotributo: 'Responsable monotributo',
	exento: 'IVA sujeto exento',
	no_inscripto: 'Sujeto no categorizado',
	consumidor_final: 'Consumidor final'
};

export const letraParaCliente = (condicion: CondicionIva): 'A' | 'B' =>
	condicion === 'responsable_inscripto' || condicion === 'monotributo' ? 'A' : 'B';

export const DOCUMENTOS_RECEPTOR = { CUIT: 80, DNI: 96, SIN_IDENTIFICAR: 99 } as const;

export const formatearFactura = (tipo: TipoFactura, puntoVenta: number, numero: number | null) =>
	`${tipo} ${String(puntoVenta).padStart(4, '0')}-${numero ? String(numero).padStart(8, '0') : '········'}`;

export const CLASES_FACTURA = ['todas', 'factura', 'credito', 'debito', 'sin_cae'] as const;
export type ClaseFactura = (typeof CLASES_FACTURA)[number];
export const ORDEN_FACTURAS = ['comprobante', 'fecha', 'cliente', 'total'] as const;
export type OrdenFacturas = (typeof ORDEN_FACTURAS)[number];

export const ORDEN_COMPRAS = ['fecha', 'comprobante', 'proveedor', 'total', 'saldo'] as const;
export type OrdenCompras = (typeof ORDEN_COMPRAS)[number];
export const ORDEN_RECIBOS = ['numero', 'fecha', 'cliente', 'total'] as const;
export const ORDEN_ORDENES_PAGO = ['numero', 'fecha', 'proveedor', 'total'] as const;
