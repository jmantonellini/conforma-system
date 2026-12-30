import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	index,
	integer,
	pgTable,
	serial,
	text,
	uniqueIndex
} from 'drizzle-orm/pg-core';
import { empleados } from './acceso';
import { aislamiento, creado, empresa, limiteSede } from './base';
import { cotizaciones } from './cotizaciones';
import { ordenes_entrega } from './entregas';
import { ordenes_fabricacion, unidades_fabricacion } from './fabricacion';
import { pedidos } from './pedidos';
import { productos } from './productos';

export const CATEGORIAS_ADJUNTO = [
	'general',
	'plano',
	'portada',
	'recepcion',
	'despacho',
	'entrega',
	'firma_recibe',
	'firma_entrega'
] as const;

export const adjuntos = pgTable(
	'adjuntos',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		cotizacion_id: integer('cotizacion_id').references(() => cotizaciones.id, {
			onDelete: 'cascade'
		}),
		pedido_id: integer('pedido_id').references(() => pedidos.id, { onDelete: 'cascade' }),
		orden_fabricacion_id: integer('orden_fabricacion_id').references(() => ordenes_fabricacion.id, {
			onDelete: 'cascade'
		}),
		producto_id: integer('producto_id').references(() => productos.id, { onDelete: 'cascade' }),
		unidad_fabricacion_id: integer('unidad_fabricacion_id').references(
			() => unidades_fabricacion.id,
			{ onDelete: 'cascade' }
		),
		orden_entrega_id: integer('orden_entrega_id').references(() => ordenes_entrega.id, {
			onDelete: 'cascade'
		}),
		empleado_id: integer('empleado_id').references(() => empleados.id, { onDelete: 'cascade' }),
		nombre_original: text('nombre_original').notNull(),
		archivo_key: text('archivo_key').notNull(),
		mime_type: text('mime_type'),
		categoria: text('categoria', { enum: CATEGORIAS_ADJUNTO }).notNull().default('general'),
		tamano_bytes: integer('tamano_bytes'),
		miniatura: boolean('miniatura').notNull().default(false),
		created_at: creado()
	},
	(t) => [
		index('idx_adjuntos_owner_cotizacion').on(t.cotizacion_id),
		index('idx_adjuntos_owner_pedido').on(t.pedido_id),
		index('idx_adjuntos_owner_fabricacion').on(t.orden_fabricacion_id),
		index('idx_adjuntos_owner_producto').on(t.producto_id),
		index('idx_adjuntos_owner_unidad').on(t.unidad_fabricacion_id),
		index('idx_adjuntos_owner_entrega').on(t.orden_entrega_id),
		index('idx_adjuntos_owner_empleado').on(t.empleado_id),
		index('idx_adjuntos_archivo_key').on(t.archivo_key),
		uniqueIndex('idx_adjuntos_portada_producto')
			.on(t.producto_id)
			.where(sql`${t.categoria} = 'portada'`),
		check(
			'adjuntos_un_solo_propietario',
			sql`num_nonnulls(cotizacion_id, pedido_id, orden_fabricacion_id, producto_id, unidad_fabricacion_id, orden_entrega_id, empleado_id) = 1`
		),
		aislamiento(),
		limiteSede(
			'((orden_entrega_id is null or orden_entrega_id in (select id from ordenes_entrega)) and (empleado_id is null or empleado_id in (select id from empleados where sede_id = (select sede_actual()))))'
		)
	]
);
