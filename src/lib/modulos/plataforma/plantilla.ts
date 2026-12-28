import type { FlujoEstado } from '#lib/server/db/schema/index.ts';

type Concesion = readonly [modulo: string, acciones: readonly string[]];

export const ROLES_INICIALES: readonly {
	nombre: string;
	descripcion: string;
	permisos: readonly Concesion[];
}[] = [
	{ nombre: 'admin', descripcion: 'Acceso total', permisos: [] },
	{
		nombre: 'ventas',
		descripcion: 'Atención al cliente: cotizaciones, pedidos y contactos',
		permisos: [
			['cotizaciones', ['view', 'create', 'edit', 'importes']],
			['pedidos', ['view', 'create', 'edit', 'importes']],
			['contactos', ['view', 'create', 'edit', 'importes']],
			['productos', ['view', 'importes']],
			['fabricacion', ['view']],
			['envios', ['view']],
			['stock', ['view']]
		]
	},
	{
		nombre: 'produccion',
		descripcion: 'Oficina técnica y taller: productos, insumos y fabricación',
		permisos: [
			['cotizaciones', ['view', 'edit']],
			['pedidos', ['view']],
			['fabricacion', ['view', 'create', 'edit', 'delete']],
			['productos', ['view', 'create', 'edit']],
			['insumos', ['view', 'create', 'edit']],
			['stock', ['view', 'edit']]
		]
	},
	{
		nombre: 'administracion',
		descripcion: 'Cobros, envíos y reportes',
		permisos: [
			['cotizaciones', ['view', 'importes']],
			['pedidos', ['view', 'edit', 'importes']],
			['envios', ['view', 'create', 'edit']],
			['contactos', ['view', 'create', 'edit', 'importes']],
			['reportes', ['view', 'importes']]
		]
	}
];

type Estado = {
	flujo: FlujoEstado;
	nombre: string;
	slug: string;
	grupo: string;
	orden: number;
	color: string;
	es_final: boolean;
};

const estado = (
	flujo: FlujoEstado,
	nombre: string,
	slug: string,
	grupo: string,
	orden: number,
	color: string,
	es_final = false
): Estado => ({ flujo, nombre, slug, grupo, orden, color, es_final });

export const ESTADOS_INICIALES: readonly Estado[] = [
	estado('cotizacion', 'Ingresada', 'ingresada', 'entrada', 1, 'info'),
	estado('cotizacion', 'Asignada', 'asignada', 'revision', 2, 'secondary'),
	estado('cotizacion', 'En cotización', 'en_cotizacion', 'revision', 3, 'warning'),
	estado('cotizacion', 'Lista p/ enviar', 'lista_para_enviar', 'respuesta', 4, 'accent'),
	estado('cotizacion', 'Enviada', 'enviada', 'respuesta', 5, 'primary'),
	estado('cotizacion', 'Aprobada', 'aprobada', 'final', 6, 'success', true),
	estado('cotizacion', 'Rechazada', 'rechazada', 'final', 7, 'error', true),
	estado('pedido', 'Pendiente', 'pendiente', 'inicial', 0, 'warning'),
	estado('pedido', 'Preparando material', 'preparando_material', 'proceso', 1, 'secondary'),
	estado('pedido', 'En producción', 'en_produccion', 'proceso', 2, 'info'),
	estado('pedido', 'Completado', 'completado', 'proceso', 3, 'success'),
	estado('pedido', 'Entregado', 'entregado', 'final', 4, 'success', true),
	estado('pedido', 'Cancelado', 'cancelado', 'excepcion', 5, 'error', true),
	estado('pedido', 'Demorado', 'demorado', 'excepcion', 6, 'error'),
	estado('fabricacion', 'Preparando material', 'preparando_material', 'preparacion', 1, 'warning'),
	estado('fabricacion', 'En producción', 'en_produccion', 'activo', 2, 'info'),
	estado('fabricacion', 'Limpieza', 'limpieza', 'activo', 3, 'info'),
	estado('fabricacion', 'Terminado', 'terminado', 'final', 4, 'success', true),
	estado('fabricacion', 'Pausado', 'pausado', 'pausado', 5, 'error')
];

export const TRANSICIONES_INICIALES: Readonly<Record<FlujoEstado, readonly [string, string][]>> = {
	cotizacion: [
		['ingresada', 'asignada'],
		['ingresada', 'rechazada'],
		['asignada', 'en_cotizacion'],
		['asignada', 'rechazada'],
		['en_cotizacion', 'lista_para_enviar'],
		['en_cotizacion', 'rechazada'],
		['lista_para_enviar', 'enviada'],
		['lista_para_enviar', 'rechazada'],
		['enviada', 'aprobada'],
		['enviada', 'rechazada'],
		['aprobada', 'enviada']
	],
	pedido: [
		['pendiente', 'en_produccion'],
		['en_produccion', 'completado'],
		['completado', 'entregado'],
		['pendiente', 'cancelado'],
		['en_produccion', 'demorado'],
		['demorado', 'en_produccion'],
		['demorado', 'cancelado'],
		['completado', 'en_produccion'],
		['entregado', 'completado'],
		['pendiente', 'preparando_material'],
		['preparando_material', 'en_produccion'],
		['preparando_material', 'pendiente'],
		['preparando_material', 'demorado'],
		['preparando_material', 'cancelado'],
		['en_produccion', 'preparando_material'],
		['demorado', 'preparando_material']
	],
	fabricacion: [
		['preparando_material', 'en_produccion'],
		['en_produccion', 'limpieza'],
		['limpieza', 'terminado'],
		['preparando_material', 'pausado'],
		['en_produccion', 'pausado'],
		['limpieza', 'pausado'],
		['pausado', 'preparando_material'],
		['pausado', 'en_produccion'],
		['pausado', 'limpieza'],
		['en_produccion', 'preparando_material'],
		['limpieza', 'en_produccion'],
		['terminado', 'limpieza']
	]
};

export const TIPOS_INSUMO_INICIALES = [{ codigo: 'general', nombre: 'General' }] as const;

export const UNIDADES_INICIALES = [
	{ codigo: 'unidad', nombre: 'Unidad', dimension: 'general' },
	{ codigo: 'par', nombre: 'Par', dimension: 'general' },
	{ codigo: 'rollo', nombre: 'Rollo', dimension: 'general' },
	{ codigo: 'kg', nombre: 'Kilo', dimension: 'general' },
	{ codigo: 'litro', nombre: 'Litro', dimension: 'general' },
	{ codigo: 'metro', nombre: 'Metro', dimension: 'general' }
] as const;
