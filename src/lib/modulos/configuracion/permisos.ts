export const ACCIONES = [
	{ valor: 'view', etiqueta: 'Ver' },
	{ valor: 'create', etiqueta: 'Crear' },
	{ valor: 'edit', etiqueta: 'Editar' },
	{ valor: 'delete', etiqueta: 'Eliminar' },
	{ valor: 'importes', etiqueta: 'Importes' },
	{ valor: 'preparar', etiqueta: 'Preparar' },
	{ valor: 'todos', etiqueta: 'Ver todos' }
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
		descripcion:
			'Órdenes de entrega. Sin "Ver todos", cada supervisor ve y carga solo las de sus lugares',
		acciones: [...COMPLETO, 'preparar', 'todos']
	},
	{
		modulo: 'personal',
		etiqueta: 'Personal',
		descripcion: 'Fichas de empleados, altas, bajas, departamentos y puestos',
		acciones: ['view', 'create', 'edit']
	},
	{
		modulo: 'reportes',
		etiqueta: 'Reportes',
		descripcion: 'Ventas, cotizaciones, producción, insumos, consumo por lugar y altas y bajas',
		acciones: ['view', 'importes']
	},
	{
		modulo: 'finanzas',
		etiqueta: 'Finanzas',
		descripcion: 'Facturación, cobranzas, compras, pagos, bancos e impuestos',
		acciones: COMPLETO
	},
	{
		modulo: 'sedes',
		etiqueta: 'Todas las sedes',
		descripcion:
			'Ve lo de todas las sedes. Sin esto, cada usuario ve solo lo de la sede de su empleado',
		acciones: ['view']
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

export const ROL_ADMINISTRADOR = 'admin';
