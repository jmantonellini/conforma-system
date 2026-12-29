export const ACCIONES = [
	{ valor: 'view', etiqueta: 'Ver' },
	{ valor: 'create', etiqueta: 'Crear' },
	{ valor: 'edit', etiqueta: 'Editar' },
	{ valor: 'delete', etiqueta: 'Eliminar' },
	{ valor: 'importes', etiqueta: 'Importes' }
] as const;

export type Accion = (typeof ACCIONES)[number]['valor'];

type EntradaCatalogo = {
	modulo: string;
	etiqueta: string;
	descripcion: string;
	acciones: readonly Accion[];
};

const COMPLETO = ['view', 'create', 'edit', 'delete'] as const;
const CON_IMPORTES = [...COMPLETO, 'importes'] as const;

export const CATALOGO_PERMISOS: readonly EntradaCatalogo[] = [
	{
		modulo: 'cotizaciones',
		etiqueta: 'Cotizaciones',
		descripcion: 'Consultas, cotizar, asignar y enviar',
		acciones: CON_IMPORTES
	},
	{
		modulo: 'pedidos',
		etiqueta: 'Pedidos',
		descripcion: 'Incluye generar pedidos desde cotizaciones',
		acciones: CON_IMPORTES
	},
	{
		modulo: 'fabricacion',
		etiqueta: 'Fabricación',
		descripcion: 'Órdenes y unidades en producción',
		acciones: CON_IMPORTES
	},
	{ modulo: 'envios', etiqueta: 'Envíos', descripcion: 'Despachos y entregas', acciones: COMPLETO },
	{
		modulo: 'contactos',
		etiqueta: 'Contactos',
		descripcion: 'Clientes, distribuidores y proveedores',
		acciones: CON_IMPORTES
	},
	{
		modulo: 'productos',
		etiqueta: 'Productos',
		descripcion: 'Catálogo, recetas y planos',
		acciones: CON_IMPORTES
	},
	{
		modulo: 'insumos',
		etiqueta: 'Insumos',
		descripcion: 'Catálogo, importación y movimientos',
		acciones: CON_IMPORTES
	},
	{
		modulo: 'compras',
		etiqueta: 'Compras',
		descripcion: 'Órdenes de compra y recepción de mercadería',
		acciones: CON_IMPORTES
	},
	{
		modulo: 'stock',
		etiqueta: 'Stock de productos',
		descripcion: 'Existencias y movimientos de productos',
		acciones: ['view', 'edit']
	},
	{
		modulo: 'entregas',
		etiqueta: 'Entregas',
		descripcion: 'Lugares donde se entregan insumos, con su cliente y sus supervisores',
		acciones: COMPLETO
	},
	{
		modulo: 'reportes',
		etiqueta: 'Reportes',
		descripcion: 'Ventas, cotizaciones, producción e insumos',
		acciones: ['view', 'importes']
	},
	{
		modulo: 'finanzas',
		etiqueta: 'Finanzas',
		descripcion: 'Facturación, cobranzas, compras, pagos, bancos e impuestos',
		acciones: COMPLETO
	},
	{
		modulo: 'configuracion',
		etiqueta: 'Configuración',
		descripcion: 'Empresa, usuarios, empleados, roles y catálogos',
		acciones: ['view', 'edit']
	}
];

export const PERMISOS_ESTANDAR = CATALOGO_PERMISOS.flatMap(({ modulo, acciones }) =>
	acciones.map((accion) => ({ modulo, accion }))
);

export const MODULOS_CON_IMPORTES = CATALOGO_PERMISOS.filter(({ acciones }) =>
	(acciones as readonly Accion[]).includes('importes')
).map(({ modulo }) => modulo);

export const ROL_ADMINISTRADOR = 'admin';
