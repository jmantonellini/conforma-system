import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	index,
	integer,
	jsonb,
	pgTable,
	serial,
	text,
	uniqueIndex
} from 'drizzle-orm/pg-core';
import {
	cantidad,
	actualizado,
	aislamiento,
	creado,
	empresa,
	fecha,
	importe,
	moneda,
	porcentaje,
	precioUnitario,
	tipoCambio,
	tipoTrabajo
} from './base';
import { empleados, usuarios } from './acceso';
import { contactos } from './contactos';
import { estados } from './estados';
import { insumos } from './insumos';
import { pedidos } from './pedidos';
import { productos } from './productos';

export const cotizaciones = pgTable(
	'cotizaciones',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		numero_cotizacion: text('numero_cotizacion').notNull(),
		contacto_id: integer('contacto_id')
			.references(() => contactos.id, { onDelete: 'restrict' })
			.notNull(),
		contacto_distribuidor_id: integer('contacto_distribuidor_id').references(() => contactos.id, {
			onDelete: 'set null'
		}),
		canal: text('canal').notNull().default('whatsapp'),
		tipo_trabajo: tipoTrabajo(),
		descripcion: text('descripcion').notNull(),
		estado_id: integer('estado_id')
			.references(() => estados.id, { onDelete: 'restrict' })
			.notNull(),
		asignada_a: integer('asignada_a').references(() => empleados.id, { onDelete: 'set null' }),
		creada_por: integer('creada_por').references(() => usuarios.id, { onDelete: 'set null' }),
		moneda: moneda(),
		tipo_cambio: tipoCambio('tipo_cambio'),
		precio_total: importe('precio_total'),
		descuento_global_porcentaje: porcentaje('descuento_global_porcentaje').notNull().default(0),
		incluir_iva: boolean('incluir_iva').notNull().default(false),
		condiciones_pago: text('condiciones_pago'),
		validez_dias: integer('validez_dias').default(15),
		fecha_envio: fecha('fecha_envio'),
		pedido_id: integer('pedido_id').references(() => pedidos.id, { onDelete: 'set null' }),
		observaciones: text('observaciones'),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_cotizaciones_empresa_numero').on(t.empresa_id, t.numero_cotizacion),
		check('cotizaciones_moneda_valida', sql`${t.moneda} IN ('USD', 'ARS')`),
		check('cotizaciones_ars_con_cambio', sql`${t.moneda} = 'USD' OR ${t.tipo_cambio} > 0`),
		aislamiento()
	]
);

export const lineas_cotizacion = pgTable(
	'lineas_cotizacion',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		cotizacion_id: integer('cotizacion_id')
			.references(() => cotizaciones.id, { onDelete: 'cascade' })
			.notNull(),
		producto_id: integer('producto_id').references(() => productos.id, { onDelete: 'set null' }),
		insumo_id: integer('insumo_id').references(() => insumos.id, { onDelete: 'set null' }),
		es_personalizado: boolean('es_personalizado').default(false),
		visible_cliente: boolean('visible_cliente').notNull().default(true),
		es_flete_recepcion: boolean('es_flete_recepcion').notNull().default(false),
		descripcion: text('descripcion').notNull(),
		cantidad: integer('cantidad').notNull().default(1),
		precio_unitario: precioUnitario('precio_unitario').notNull(),
		subtotal: importe('subtotal').generatedAlwaysAs(sql`cantidad * precio_unitario`),
		precio_lista_unitario: precioUnitario('precio_lista_unitario').notNull().default(0),
		margen_porcentaje: porcentaje('margen_porcentaje').notNull().default(0),
		costo_materiales: precioUnitario('costo_materiales').notNull().default(0),
		insumos_snapshot: jsonb('insumos_snapshot'),
		orden_linea: integer('orden_linea'),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [index('idx_lineas_cotizacion').on(t.cotizacion_id), aislamiento()]
);

export const notas_cotizacion = pgTable(
	'notas_cotizacion',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		cotizacion_id: integer('cotizacion_id')
			.references(() => cotizaciones.id, { onDelete: 'cascade' })
			.notNull(),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		contenido: text('contenido').notNull(),
		created_at: creado()
	},
	(t) => [index('idx_notas_cotizacion').on(t.cotizacion_id), aislamiento()]
);

export const plantillas_insumos = pgTable(
	'plantillas_insumos',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		nombre: text('nombre').notNull(),
		descripcion: text('descripcion'),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_plantillas_insumos_empresa_nombre').on(t.empresa_id, t.nombre),
		aislamiento()
	]
);

export const plantilla_insumos_items = pgTable(
	'plantilla_insumos_items',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		plantilla_id: integer('plantilla_id')
			.references(() => plantillas_insumos.id, { onDelete: 'cascade' })
			.notNull(),
		insumo_id: integer('insumo_id')
			.references(() => insumos.id, { onDelete: 'restrict' })
			.notNull(),
		cantidad: cantidad('cantidad').notNull().default(1),
		orden: integer('orden').notNull().default(0)
	},
	(t) => [
		uniqueIndex('idx_plantilla_insumos_items_insumo').on(t.plantilla_id, t.insumo_id),
		check('plantilla_insumos_items_cantidad_valida', sql`${t.cantidad} > 0`),
		aislamiento()
	]
);
