import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { ESTADOS_ORDEN_COMPRA } from '#lib/modulos/compras/tipos.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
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
import { empleados, usuarios } from './acceso';
import { proveedores } from './contactos';
import { depositos, insumo_presentaciones, insumos, movimientos_insumos } from './insumos';
import { pedidos } from './pedidos';

export const ordenes_compra = pgTable(
	'ordenes_compra',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		numero: integer('numero').notNull(),
		proveedor_id: integer('proveedor_id')
			.references(() => proveedores.id, { onDelete: 'restrict' })
			.notNull(),
		fecha: fecha('fecha').notNull().defaultNow(),
		fecha_entrega: fecha('fecha_entrega'),
		moneda: text('moneda', { enum: MONEDAS }).notNull().default('ARS'),
		estado: text('estado', { enum: ESTADOS_ORDEN_COMPRA }).notNull().default('borrador'),
		total: importe('total').notNull().default(0),
		condiciones: text('condiciones'),
		lugar_entrega: text('lugar_entrega'),
		deposito_id: integer('deposito_id').references(() => depositos.id, { onDelete: 'set null' }),
		observaciones: text('observaciones'),
		pedido_id: integer('pedido_id').references(() => pedidos.id, { onDelete: 'set null' }),
		creada_por: integer('creada_por').references(() => usuarios.id, { onDelete: 'set null' }),
		responsable_id: integer('responsable_id').references(() => empleados.id, {
			onDelete: 'set null'
		}),
		enviada_at: fecha('enviada_at'),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_ordenes_compra_numero').on(t.empresa_id, t.numero),
		index('idx_ordenes_compra_proveedor').on(t.proveedor_id, t.fecha),
		index('idx_ordenes_compra_pedido').on(t.pedido_id),
		index('idx_ordenes_compra_deposito').on(t.deposito_id),
		aislamiento(),
		limiteSede('deposito_id in (select id from depositos)')
	]
);

export const orden_compra_lineas = pgTable(
	'orden_compra_lineas',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		orden_compra_id: integer('orden_compra_id')
			.references(() => ordenes_compra.id, { onDelete: 'cascade' })
			.notNull(),
		posicion: integer('posicion').notNull(),
		insumo_id: integer('insumo_id').references(() => insumos.id, { onDelete: 'restrict' }),
		descripcion: text('descripcion').notNull(),
		codigo_proveedor: text('codigo_proveedor'),
		unidad: text('unidad'),
		presentacion_id: integer('presentacion_id').references(() => insumo_presentaciones.id, {
			onDelete: 'restrict'
		}),
		factor: cantidad('factor').notNull().default(1),
		cantidad: cantidad('cantidad').notNull(),
		precio_unitario: precioUnitario('precio_unitario').notNull().default(0),
		cantidad_recibida: cantidad('cantidad_recibida').notNull().default(0)
	},
	(t) => [
		index('idx_orden_compra_lineas_orden').on(t.orden_compra_id, t.posicion),
		index('idx_orden_compra_lineas_insumo').on(t.insumo_id),
		index('idx_orden_compra_lineas_presentacion').on(t.presentacion_id),
		check('orden_compra_lineas_factor_positivo', sql`${t.factor} > 0`),
		check('orden_compra_lineas_cantidad_positiva', sql`${t.cantidad} > 0`),
		check('orden_compra_lineas_recibida_valida', sql`${t.cantidad_recibida} >= 0`),
		aislamiento(),
		limiteSede('orden_compra_id in (select id from ordenes_compra)')
	]
);

export const recepciones_compra = pgTable(
	'recepciones_compra',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		orden_compra_id: integer('orden_compra_id')
			.references(() => ordenes_compra.id, { onDelete: 'cascade' })
			.notNull(),
		fecha: fecha('fecha').notNull().defaultNow(),
		remito: text('remito'),
		observaciones: text('observaciones'),
		recibio_id: integer('recibio_id').references(() => empleados.id, { onDelete: 'set null' }),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		created_at: creado()
	},
	(t) => [
		index('idx_recepciones_compra_orden').on(t.orden_compra_id),
		aislamiento(),
		limiteSede('orden_compra_id in (select id from ordenes_compra)')
	]
);

export const recepcion_compra_lineas = pgTable(
	'recepcion_compra_lineas',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		recepcion_id: integer('recepcion_id')
			.references(() => recepciones_compra.id, { onDelete: 'cascade' })
			.notNull(),
		linea_id: integer('linea_id')
			.references(() => orden_compra_lineas.id, { onDelete: 'cascade' })
			.notNull(),
		cantidad: cantidad('cantidad').notNull(),
		movimiento_id: integer('movimiento_id').references(() => movimientos_insumos.id, {
			onDelete: 'set null'
		})
	},
	(t) => [
		index('idx_recepcion_compra_lineas_recepcion').on(t.recepcion_id),
		index('idx_recepcion_compra_lineas_linea').on(t.linea_id),
		check('recepcion_compra_lineas_cantidad_positiva', sql`${t.cantidad} > 0`),
		aislamiento(),
		limiteSede('recepcion_id in (select id from recepciones_compra)')
	]
);
