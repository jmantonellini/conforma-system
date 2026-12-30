import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	doublePrecision,
	index,
	integer,
	pgTable,
	serial,
	text,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { usuarios } from './acceso';
import { ESTADOS_ENTREGA } from '#lib/modulos/entregas/tipos.ts';
import {
	actualizado,
	aislamiento,
	cantidad,
	creado,
	empresa,
	fecha,
	importe,
	precioUnitario,
	limiteSede
} from './base';
import { contactos } from './contactos';
import { depositos, insumo_presentaciones, insumos } from './insumos';

export const lugares = pgTable(
	'lugares',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		contacto_id: integer('contacto_id')
			.references(() => contactos.id, { onDelete: 'restrict' })
			.notNull(),
		deposito_id: integer('deposito_id')
			.references(() => depositos.id, { onDelete: 'restrict' })
			.notNull(),
		nombre: text('nombre').notNull(),
		direccion: text('direccion'),
		localidad: text('localidad'),
		provincia: text('provincia'),
		latitud: doublePrecision('latitud'),
		longitud: doublePrecision('longitud'),
		observaciones: text('observaciones'),
		tope_mensual: importe('tope_mensual'),
		activo: boolean('activo').notNull().default(true),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_lugares_contacto_nombre').on(t.contacto_id, sql`lower(${t.nombre})`),
		index('idx_lugares_empresa').on(t.empresa_id),
		index('idx_lugares_deposito').on(t.deposito_id),
		check('lugares_coordenadas', sql`num_nonnulls(${t.latitud}, ${t.longitud}) in (0, 2)`),
		check('lugares_tope_mensual', sql`${t.tope_mensual} > 0`),
		aislamiento(),
		limiteSede('deposito_id in (select id from depositos)')
	]
);

export const lugar_responsables = pgTable(
	'lugar_responsables',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		lugar_id: integer('lugar_id')
			.references(() => lugares.id, { onDelete: 'cascade' })
			.notNull(),
		usuario_id: integer('usuario_id')
			.references(() => usuarios.id, { onDelete: 'cascade' })
			.notNull()
	},
	(t) => [
		uniqueIndex('idx_lugar_responsables').on(t.lugar_id, t.usuario_id),
		index('idx_lugar_responsables_usuario').on(t.usuario_id),
		aislamiento(),
		limiteSede('lugar_id in (select id from lugares)')
	]
);

export const ordenes_entrega = pgTable(
	'ordenes_entrega',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		numero: integer('numero').notNull(),
		lugar_id: integer('lugar_id')
			.references(() => lugares.id, { onDelete: 'restrict' })
			.notNull(),
		deposito_id: integer('deposito_id')
			.references(() => depositos.id, { onDelete: 'restrict' })
			.notNull(),
		supervisor_id: integer('supervisor_id').references(() => usuarios.id, {
			onDelete: 'set null'
		}),
		estado: text('estado', { enum: ESTADOS_ENTREGA }).notNull().default('por_preparar'),
		fecha: fecha('fecha').notNull().defaultNow(),
		fecha_entrega: fecha('fecha_entrega'),
		orden_compra_cliente: text('orden_compra_cliente'),
		notas: text('notas'),
		recibio: text('recibio'),
		entregada_at: fecha('entregada_at'),
		entregada_por: integer('entregada_por').references(() => usuarios.id, {
			onDelete: 'set null'
		}),
		entrega_clave: uuid('entrega_clave'),
		creada_por: integer('creada_por').references(() => usuarios.id, { onDelete: 'set null' }),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_ordenes_entrega_numero').on(t.empresa_id, t.numero),
		index('idx_ordenes_entrega_estado').on(t.empresa_id, t.estado),
		index('idx_ordenes_entrega_lugar').on(t.lugar_id, t.fecha),
		index('idx_ordenes_entrega_deposito').on(t.deposito_id),
		index('idx_ordenes_entrega_supervisor').on(t.supervisor_id),
		check(
			'ordenes_entrega_entregada',
			sql`${t.estado} <> 'entregada' OR (${t.entregada_at} IS NOT NULL AND ${t.recibio} IS NOT NULL)`
		),
		aislamiento(),
		limiteSede('deposito_id in (select id from depositos)')
	]
);

export const orden_entrega_lineas = pgTable(
	'orden_entrega_lineas',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		orden_entrega_id: integer('orden_entrega_id')
			.references(() => ordenes_entrega.id, { onDelete: 'cascade' })
			.notNull(),
		posicion: integer('posicion').notNull(),
		insumo_id: integer('insumo_id')
			.references(() => insumos.id, { onDelete: 'restrict' })
			.notNull(),
		insumo_pedido_id: integer('insumo_pedido_id').references(() => insumos.id, {
			onDelete: 'restrict'
		}),
		presentacion_id: integer('presentacion_id').references(() => insumo_presentaciones.id, {
			onDelete: 'restrict'
		}),
		factor: cantidad('factor').notNull().default(1),
		unidad: text('unidad').notNull(),
		cantidad: cantidad('cantidad').notNull(),
		cantidad_preparada: cantidad('cantidad_preparada'),
		cantidad_entregada: cantidad('cantidad_entregada'),
		costo_unitario: precioUnitario('costo_unitario')
	},
	(t) => [
		index('idx_orden_entrega_lineas_orden').on(t.orden_entrega_id, t.posicion),
		index('idx_orden_entrega_lineas_insumo').on(t.insumo_id),
		index('idx_orden_entrega_lineas_pedido').on(t.insumo_pedido_id),
		index('idx_orden_entrega_lineas_presentacion').on(t.presentacion_id),
		check(
			'orden_entrega_lineas_cantidades',
			sql`${t.factor} > 0 AND ${t.cantidad} > 0 AND ${t.cantidad_preparada} >= 0 AND ${t.cantidad_entregada} >= 0 AND ${t.cantidad_entregada} <= ${t.cantidad_preparada}`
		),
		aislamiento(),
		limiteSede('orden_entrega_id in (select id from ordenes_entrega)')
	]
);
