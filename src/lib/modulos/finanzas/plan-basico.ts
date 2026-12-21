import type { RolContable, TipoCuentaContable } from './contabilidad';
import type { CategoriaCompra } from './tipos';

export type CuentaBasica = {
	codigo: string;
	nombre: string;
	tipo: TipoCuentaContable;
	padre?: string;
	categoria?: CategoriaCompra;
	roles?: RolContable[];
};

export const PLAN_BASICO: CuentaBasica[] = [
	{ codigo: '1', nombre: 'Activo', tipo: 'activo' },
	{ codigo: '1.01', nombre: 'Caja', tipo: 'activo', padre: '1', roles: ['caja'] },
	{ codigo: '1.02', nombre: 'Bancos', tipo: 'activo', padre: '1' },
	{ codigo: '1.03', nombre: 'Cheques en cartera', tipo: 'activo', padre: '1', roles: ['valores'] },
	{
		codigo: '1.04',
		nombre: 'E-cheqs en cartera',
		tipo: 'activo',
		padre: '1',
		roles: ['valores_electronicos']
	},
	{
		codigo: '1.05',
		nombre: 'Cheques rechazados',
		tipo: 'activo',
		padre: '1',
		roles: ['cheques_rechazados']
	},
	{ codigo: '1.06', nombre: 'Inversiones', tipo: 'activo', padre: '1' },
	{
		codigo: '1.07',
		nombre: 'Deudores por ventas',
		tipo: 'activo',
		padre: '1',
		roles: ['deudores']
	},
	{
		codigo: '1.08',
		nombre: 'IVA crédito fiscal',
		tipo: 'activo',
		padre: '1',
		roles: ['iva_credito']
	},
	{
		codigo: '1.09',
		nombre: 'Percepciones de IVA',
		tipo: 'activo',
		padre: '1',
		roles: ['percepcion_iva']
	},
	{
		codigo: '1.10',
		nombre: 'Retenciones de IVA',
		tipo: 'activo',
		padre: '1',
		roles: ['retencion_iva']
	},
	{
		codigo: '1.11',
		nombre: 'Retenciones y percepciones de Ingresos Brutos',
		tipo: 'activo',
		padre: '1',
		roles: ['percepcion_iibb', 'retencion_iibb']
	},
	{
		codigo: '1.12',
		nombre: 'Retenciones de Ganancias sufridas',
		tipo: 'activo',
		padre: '1',
		roles: ['retencion_ganancias']
	},
	{
		codigo: '1.13',
		nombre: 'Retenciones de SUSS',
		tipo: 'activo',
		padre: '1',
		roles: ['retencion_suss']
	},
	{ codigo: '1.14', nombre: 'Maquinarias y herramientas', tipo: 'activo', padre: '1' },
	{ codigo: '2', nombre: 'Pasivo', tipo: 'pasivo' },
	{ codigo: '2.01', nombre: 'Proveedores', tipo: 'pasivo', padre: '2', roles: ['proveedores'] },
	{
		codigo: '2.02',
		nombre: 'IVA débito fiscal',
		tipo: 'pasivo',
		padre: '2',
		roles: ['iva_debito']
	},
	{
		codigo: '2.03',
		nombre: 'Retenciones de Ganancias a depositar',
		tipo: 'pasivo',
		padre: '2',
		roles: ['retencion_practicada']
	},
	{ codigo: '2.04', nombre: 'Impuestos a pagar', tipo: 'pasivo', padre: '2' },
	{ codigo: '2.05', nombre: 'Sueldos y cargas sociales a pagar', tipo: 'pasivo', padre: '2' },
	{ codigo: '2.06', nombre: 'Préstamos', tipo: 'pasivo', padre: '2' },
	{ codigo: '3', nombre: 'Patrimonio neto', tipo: 'patrimonio' },
	{ codigo: '3.01', nombre: 'Capital y aportes', tipo: 'patrimonio', padre: '3' },
	{
		codigo: '3.02',
		nombre: 'Saldos iniciales',
		tipo: 'patrimonio',
		padre: '3',
		roles: ['saldo_inicial']
	},
	{ codigo: '4', nombre: 'Ingresos', tipo: 'ingreso' },
	{ codigo: '4.01', nombre: 'Ventas', tipo: 'ingreso', padre: '4', roles: ['ventas'] },
	{ codigo: '4.02', nombre: 'Otros ingresos', tipo: 'ingreso', padre: '4' },
	{ codigo: '5', nombre: 'Egresos', tipo: 'egreso' },
	{
		codigo: '5.01',
		nombre: 'Compras de materia prima',
		tipo: 'egreso',
		padre: '5',
		categoria: 'materia_prima'
	},
	{
		codigo: '5.02',
		nombre: 'Insumos y herramientas',
		tipo: 'egreso',
		padre: '5',
		categoria: 'insumos'
	},
	{
		codigo: '5.03',
		nombre: 'Trabajos de terceros',
		tipo: 'egreso',
		padre: '5',
		categoria: 'servicios'
	},
	{ codigo: '5.04', nombre: 'Fletes', tipo: 'egreso', padre: '5', categoria: 'fletes' },
	{
		codigo: '5.05',
		nombre: 'Reparaciones y mantenimiento',
		tipo: 'egreso',
		padre: '5',
		categoria: 'mantenimiento'
	},
	{
		codigo: '5.06',
		nombre: 'Luz, gas, agua e internet',
		tipo: 'egreso',
		padre: '5',
		categoria: 'servicios_publicos'
	},
	{ codigo: '5.07', nombre: 'Alquileres', tipo: 'egreso', padre: '5', categoria: 'alquiler' },
	{ codigo: '5.08', nombre: 'Honorarios', tipo: 'egreso', padre: '5', categoria: 'honorarios' },
	{
		codigo: '5.09',
		nombre: 'Impuestos y tasas',
		tipo: 'egreso',
		padre: '5',
		categoria: 'impuestos',
		roles: ['otros_impuestos']
	},
	{ codigo: '5.10', nombre: 'Sueldos y cargas sociales', tipo: 'egreso', padre: '5' },
	{
		codigo: '5.11',
		nombre: 'Gastos bancarios',
		tipo: 'egreso',
		padre: '5',
		roles: ['gastos_bancarios']
	},
	{
		codigo: '5.12',
		nombre: 'Intereses financieros',
		tipo: 'egreso',
		padre: '5',
		roles: ['costo_cheques']
	},
	{
		codigo: '5.13',
		nombre: 'Gastos generales',
		tipo: 'egreso',
		padre: '5',
		categoria: 'otros'
	},
	{
		codigo: '5.14',
		nombre: 'Ajustes y redondeos',
		tipo: 'egreso',
		padre: '5',
		roles: ['ajustes']
	}
];
