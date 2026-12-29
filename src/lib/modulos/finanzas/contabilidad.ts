import { redondearPrecio } from '#lib/utils/precios.ts';

export const TIPOS_CUENTA_CONTABLE = [
	'activo',
	'pasivo',
	'patrimonio',
	'ingreso',
	'egreso',
	'orden'
] as const;
export type TipoCuentaContable = (typeof TIPOS_CUENTA_CONTABLE)[number];

export const ETIQUETA_TIPO_CONTABLE: Record<TipoCuentaContable, string> = {
	activo: 'Activo',
	pasivo: 'Pasivo',
	patrimonio: 'Patrimonio neto',
	ingreso: 'Ingresos',
	egreso: 'Egresos',
	orden: 'Ajustes y apertura'
};

export const ROLES_CONTABLES = [
	'proveedores',
	'deudores',
	'ventas',
	'iva_debito',
	'iva_credito',
	'percepcion_iva',
	'percepcion_iibb',
	'otros_impuestos',
	'retencion_practicada',
	'retencion_ganancias',
	'retencion_iva',
	'retencion_iibb',
	'retencion_suss',
	'valores',
	'valores_electronicos',
	'cheques_rechazados',
	'caja',
	'gastos_bancarios',
	'costo_cheques',
	'ajustes',
	'saldo_inicial'
] as const;
export type RolContable = (typeof ROLES_CONTABLES)[number];

export const ETIQUETA_ROL: Record<RolContable, string> = {
	proveedores: 'Deuda con proveedores',
	deudores: 'Deuda de clientes',
	ventas: 'Ventas',
	iva_debito: 'IVA débito fiscal',
	iva_credito: 'IVA crédito fiscal',
	percepcion_iva: 'Percepciones de IVA',
	percepcion_iibb: 'Percepciones de Ingresos Brutos',
	otros_impuestos: 'Otros impuestos de las compras',
	retencion_practicada: 'Retenciones de Ganancias a proveedores',
	retencion_ganancias: 'Retenciones de Ganancias de clientes',
	retencion_iva: 'Retenciones de IVA de clientes',
	retencion_iibb: 'Retenciones de Ingresos Brutos de clientes',
	retencion_suss: 'Retenciones de SUSS de clientes',
	valores: 'Cheques en cartera',
	valores_electronicos: 'E-cheqs en cartera',
	cheques_rechazados: 'Cheques rechazados',
	caja: 'Efectivo sin caja indicada',
	gastos_bancarios: 'Gastos bancarios',
	costo_cheques: 'Intereses por venta de cheques',
	ajustes: 'Ajustes y redondeos',
	saldo_inicial: 'Contrapartida de saldos iniciales'
};

export const LIBROS = ['compras', 'pagos', 'ventas', 'cobranzas', 'tesoreria'] as const;
export type Libro = (typeof LIBROS)[number];

export const ETIQUETA_LIBRO: Record<Libro, string> = {
	compras: 'Compras',
	pagos: 'Pagos',
	ventas: 'Ventas',
	cobranzas: 'Cobranzas',
	tesoreria: 'Tesorería'
};

export type Cuentas = Partial<Record<RolContable, number>>;

export type Partida = {
	cuenta: number | null | undefined;
	importe: number;
	falta: string;
};

export type Renglon = { cuenta_id: number | null; debe: number; haber: number; falta?: string };

export type Asiento = {
	clave: string;
	libro: Libro;
	fecha: Date;
	concepto: string;
	enlace: string;
	importado: boolean;
	renglones: Renglon[];
	problemas: string[];
};

const TOLERANCIA_REDONDEO = 1;

const suma = (valores: number[]) => redondearPrecio(valores.reduce((s, v) => s + v, 0));

export function porRol(cuentas: Cuentas, rol: RolContable, importe: number): Partida {
	return { cuenta: cuentas[rol], importe, falta: ETIQUETA_ROL[rol] };
}

export function armarRenglones(partidas: Partida[], cuentas: Cuentas) {
	const renglones: Renglon[] = [];
	const agregar = ({ cuenta, importe, falta }: Partida) => {
		const valor = redondearPrecio(importe);
		if (!valor) return;
		const lado = valor > 0 ? 'debe' : 'haber';
		const igual = renglones.find(
			(r) => r[lado] > 0 && r.cuenta_id === (cuenta ?? null) && (cuenta ? true : r.falta === falta)
		);
		if (igual) {
			igual[lado] = redondearPrecio(igual[lado] + Math.abs(valor));
			return;
		}
		renglones.push({
			cuenta_id: cuenta ?? null,
			debe: valor > 0 ? valor : 0,
			haber: valor < 0 ? -valor : 0,
			...(cuenta ? {} : { falta })
		});
	};
	partidas.forEach(agregar);

	const problemas: string[] = [];
	const diferencia = suma(renglones.map((r) => r.debe - r.haber));
	if (diferencia && Math.abs(diferencia) <= TOLERANCIA_REDONDEO) {
		agregar(porRol(cuentas, 'ajustes', -diferencia));
	} else if (diferencia) {
		problemas.push('El debe y el haber no coinciden');
	}
	for (const falta of new Set(renglones.flatMap((r) => (r.falta ? [r.falta] : [])))) {
		problemas.push(`Falta la cuenta: ${falta}`);
	}
	renglones.sort((a, b) => Number(b.debe > 0) - Number(a.debe > 0));
	return { renglones, problemas };
}

export type CompraContable = {
	credito: boolean;
	total: number;
	cambio: number;
	iva: number;
	percepcion_iva: number;
	percepcion_iibb: number;
	otros_impuestos: number;
	neto: number;
	imputaciones: { cuenta_id: number; importe: number }[];
};

export function partidasCompra(c: CompraContable, cuentas: Cuentas): Partida[] {
	const signo = (c.credito ? -1 : 1) * c.cambio;
	const imputado = suma(c.imputaciones.map((i) => i.importe));
	return [
		...c.imputaciones.map((i) => ({
			cuenta: i.cuenta_id,
			importe: signo * i.importe,
			falta: ''
		})),
		{
			cuenta: null,
			importe: signo * redondearPrecio(c.neto - imputado),
			falta: 'cuenta de la compra'
		},
		porRol(cuentas, 'iva_credito', signo * c.iva),
		porRol(cuentas, 'percepcion_iva', signo * c.percepcion_iva),
		porRol(cuentas, 'percepcion_iibb', signo * c.percepcion_iibb),
		porRol(cuentas, 'otros_impuestos', signo * c.otros_impuestos),
		porRol(cuentas, 'proveedores', -signo * c.total)
	];
}

export type VentaContable = { credito: boolean; total: number; iva: number };

export function partidasVenta(f: VentaContable, cuentas: Cuentas): Partida[] {
	const signo = f.credito ? -1 : 1;
	return [
		porRol(cuentas, 'deudores', signo * f.total),
		porRol(cuentas, 'ventas', -signo * redondearPrecio(f.total - f.iva)),
		porRol(cuentas, 'iva_debito', -signo * f.iva)
	];
}

export type MedioContable = {
	tipo:
		| 'efectivo'
		| 'transferencia'
		| 'tarjeta'
		| 'cheque'
		| 'cheque_tercero'
		| 'cheque_propio'
		| 'retencion'
		| 'ajuste';
	importe: number;
	cuenta_contable_id: number | null;
	cuenta_nombre: string | null;
	electronico: boolean;
	impuesto: 'ganancias' | 'iva' | 'iibb' | 'suss' | null;
};

const rolValores = (electronico: boolean): RolContable =>
	electronico ? 'valores_electronicos' : 'valores';

function partidaMedio(m: MedioContable, importe: number, cuentas: Cuentas, retencion: RolContable) {
	if (m.tipo === 'retencion') return porRol(cuentas, retencion, importe);
	if (m.tipo === 'ajuste') return porRol(cuentas, 'ajustes', importe);
	if (m.tipo === 'cheque' || m.tipo === 'cheque_tercero') {
		return porRol(cuentas, rolValores(m.electronico), importe);
	}
	if (m.tipo === 'efectivo' && !m.cuenta_nombre) return porRol(cuentas, 'caja', importe);
	return {
		cuenta: m.cuenta_contable_id,
		importe,
		falta: m.cuenta_nombre ?? 'banco del movimiento'
	};
}

export function partidasPago(
	pago: { total: number; cambio: number; medios: MedioContable[] },
	cuentas: Cuentas
): Partida[] {
	return [
		porRol(cuentas, 'proveedores', pago.total * pago.cambio),
		...pago.medios.map((m) =>
			partidaMedio(m, -m.importe * pago.cambio, cuentas, 'retencion_practicada')
		)
	];
}

export function partidasRecibo(
	recibo: { total: number; cambio: number; ajuste: boolean; medios: MedioContable[] },
	cuentas: Cuentas
): Partida[] {
	return [
		...recibo.medios.map((m) =>
			partidaMedio(
				recibo.ajuste ? { ...m, tipo: 'ajuste' } : m,
				m.importe * recibo.cambio,
				cuentas,
				`retencion_${m.impuesto ?? 'ganancias'}`
			)
		),
		porRol(cuentas, 'deudores', -recibo.total * recibo.cambio)
	];
}

export type MovimientoContable = {
	tipo:
		| 'deposito_cheque'
		| 'venta_cheque'
		| 'gasto_bancario'
		| 'transferencia'
		| 'ingreso'
		| 'egreso'
		| 'ajuste';
	importe: number;
	cuenta_contable_id: number | null;
	cuenta_nombre: string;
	contracuenta_id: number | null;
	saldo_inicial: boolean;
	electronico: boolean;
	con_cheque: boolean;
	destino: { cuenta_contable_id: number | null; cuenta_nombre: string } | null;
};

export function partidasMovimiento(m: MovimientoContable, cuentas: Cuentas): Partida[] {
	const banco = { cuenta: m.cuenta_contable_id, importe: m.importe, falta: m.cuenta_nombre };
	const contra = (rol: RolContable) => porRol(cuentas, rol, -m.importe);
	const elegida = (falta: string) => ({
		cuenta: m.contracuenta_id,
		importe: -m.importe,
		falta
	});
	if (m.contracuenta_id) return [banco, elegida('')];
	if (m.destino) {
		return [
			banco,
			{
				cuenta: m.destino.cuenta_contable_id,
				importe: -m.importe,
				falta: m.destino.cuenta_nombre
			}
		];
	}
	switch (m.tipo) {
		case 'deposito_cheque':
		case 'venta_cheque':
			return [banco, contra(rolValores(m.electronico))];
		case 'gasto_bancario':
			return [banco, contra(m.con_cheque ? 'costo_cheques' : 'gastos_bancarios')];
		case 'ajuste':
			return [banco, contra(m.saldo_inicial ? 'saldo_inicial' : 'ajustes')];
		default:
			return [banco, elegida('cuenta del movimiento')];
	}
}

export function partidasRechazo(
	cheque: { importe: number; electronico: boolean },
	cuentas: Cuentas
): Partida[] {
	return [
		porRol(cuentas, 'cheques_rechazados', cheque.importe),
		porRol(cuentas, rolValores(cheque.electronico), -cheque.importe)
	];
}

export type SaldoCuenta = { cuenta_id: number | null; debe: number; haber: number; saldo: number };

export function sumasYSaldos(asientos: Asiento[]): SaldoCuenta[] {
	const totales = new Map<number | null, { debe: number; haber: number }>();
	for (const { renglones } of asientos) {
		for (const r of renglones) {
			const total = totales.get(r.cuenta_id) ?? { debe: 0, haber: 0 };
			total.debe += r.debe;
			total.haber += r.haber;
			totales.set(r.cuenta_id, total);
		}
	}
	return [...totales].map(([cuenta_id, { debe, haber }]) => ({
		cuenta_id,
		debe: redondearPrecio(debe),
		haber: redondearPrecio(haber),
		saldo: redondearPrecio(debe - haber)
	}));
}

export const ordenNuevaCuenta = (codigo: string) => `~${codigo}`;

const comparar = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type NodoPlan = { id: number; padre_id: number | null; orden: string; codigo: string };

export function ordenarPlan<T extends NodoPlan>(cuentas: T[]) {
	const ids = new Set(cuentas.map((c) => c.id));
	const hijos = Map.groupBy(cuentas, (c) =>
		c.padre_id && ids.has(c.padre_id) ? c.padre_id : null
	);
	const resultado: (T & { nivel: number })[] = [];
	const recorrer = (padre: number | null, nivel: number) => {
		const grupo = (hijos.get(padre) ?? []).toSorted(
			(a, b) => comparar(a.orden, b.orden) || comparar(a.codigo, b.codigo)
		);
		for (const cuenta of grupo) {
			resultado.push({ ...cuenta, nivel });
			recorrer(cuenta.id, nivel + 1);
		}
	};
	recorrer(null, 0);
	return resultado;
}

const porClave = new Intl.Collator('es', { numeric: true });

export function compararAsientos(a: Asiento, b: Asiento) {
	return (
		a.fecha.getTime() - b.fecha.getTime() ||
		LIBROS.indexOf(a.libro) - LIBROS.indexOf(b.libro) ||
		porClave.compare(a.clave, b.clave)
	);
}
