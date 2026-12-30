import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	index,
	integer,
	pgTable,
	serial,
	text,
	uniqueIndex,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import {
	actualizado,
	aislamiento,
	cantidad,
	creado,
	empresa,
	fecha,
	importe,
	precioUnitario,
	tipoCambio,
	limiteSede
} from './base';
import {
	ALICUOTAS,
	CONDICIONES_IVA,
	CONDICIONES_VENTA,
	ESTADOS_FACTURA,
	TIPOS_FACTURA
} from '#lib/modulos/finanzas/tipos.ts';
import { usuarios } from './acceso';
import { contactos } from './contactos';
import { lineas_pedido, pedidos } from './pedidos';
import { recibos } from './finanzas';

export const facturas = pgTable(
	'facturas',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		tipo: text('tipo', { enum: TIPOS_FACTURA }).notNull(),
		punto_venta: integer('punto_venta').notNull(),
		numero: integer('numero'),
		numero_intentado: integer('numero_intentado'),
		fecha: fecha('fecha').notNull(),
		concepto: integer('concepto').notNull().default(3),
		fecha_servicio_desde: fecha('fecha_servicio_desde'),
		fecha_servicio_hasta: fecha('fecha_servicio_hasta'),
		fecha_vencimiento_pago: fecha('fecha_vencimiento_pago'),
		contacto_id: integer('contacto_id')
			.references(() => contactos.id, { onDelete: 'restrict' })
			.notNull(),
		pedido_id: integer('pedido_id').references(() => pedidos.id, { onDelete: 'set null' }),
		factura_asociada_id: integer('factura_asociada_id').references((): AnyPgColumn => facturas.id, {
			onDelete: 'restrict'
		}),
		receptor_razon_social: text('receptor_razon_social').notNull(),
		receptor_documento_tipo: integer('receptor_documento_tipo').notNull(),
		receptor_documento: text('receptor_documento').notNull(),
		receptor_condicion_iva: text('receptor_condicion_iva', { enum: CONDICIONES_IVA }).notNull(),
		receptor_domicilio: text('receptor_domicilio'),
		condicion_venta: text('condicion_venta', { enum: CONDICIONES_VENTA })
			.notNull()
			.default('cuenta_corriente'),
		precios_con_iva: boolean('precios_con_iva').notNull().default(true),
		cotizacion_usd: tipoCambio('cotizacion_usd'),
		neto_gravado: importe('neto_gravado').notNull().default(0),
		iva: importe('iva').notNull().default(0),
		no_gravado: importe('no_gravado').notNull().default(0),
		exento: importe('exento').notNull().default(0),
		total: importe('total').notNull(),
		observaciones: text('observaciones'),
		estado: text('estado', { enum: ESTADOS_FACTURA }).notNull().default('pendiente'),
		cae: text('cae'),
		cae_vencimiento: fecha('cae_vencimiento'),
		mensaje_arca: text('mensaje_arca'),
		simulada: boolean('simulada').notNull().default(false),
		cobrado_previo: importe('cobrado_previo').notNull().default(0),
		origen_externo: text('origen_externo'),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_facturas_numero').on(t.empresa_id, t.tipo, t.punto_venta, t.numero),
		index('idx_facturas_contacto').on(t.contacto_id, t.fecha),
		index('idx_facturas_pedido').on(t.pedido_id),
		index('idx_facturas_asociada').on(t.factura_asociada_id),
		uniqueIndex('idx_facturas_origen').on(t.empresa_id, t.origen_externo),
		check('facturas_total_positivo', sql`${t.total} > 0`),
		check(
			'facturas_autorizada_con_cae',
			sql`${t.estado} <> 'autorizada' OR (${t.cae} IS NOT NULL AND ${t.numero} IS NOT NULL)`
		),
		aislamiento(),
		limiteSede('punto_venta in (select punto_venta from sedes)')
	]
);

export const factura_lineas = pgTable(
	'factura_lineas',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		factura_id: integer('factura_id')
			.references(() => facturas.id, { onDelete: 'cascade' })
			.notNull(),
		orden: integer('orden').notNull(),
		descripcion: text('descripcion').notNull(),
		cantidad: cantidad('cantidad').notNull(),
		precio_unitario: precioUnitario('precio_unitario').notNull(),
		alicuota: text('alicuota', { enum: ALICUOTAS }).notNull().default('21'),
		importe: importe('importe').notNull(),
		linea_pedido_id: integer('linea_pedido_id').references(() => lineas_pedido.id, {
			onDelete: 'set null'
		})
	},
	(t) => [
		index('idx_factura_lineas_factura').on(t.factura_id),
		check('factura_lineas_cantidad_positiva', sql`${t.cantidad} > 0`),
		aislamiento(),
		limiteSede('factura_id in (select id from facturas)')
	]
);

export const recibo_imputaciones = pgTable(
	'recibo_imputaciones',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		recibo_id: integer('recibo_id')
			.references(() => recibos.id, { onDelete: 'cascade' })
			.notNull(),
		factura_id: integer('factura_id')
			.references(() => facturas.id, { onDelete: 'restrict' })
			.notNull(),
		importe: importe('importe').notNull()
	},
	(t) => [
		index('idx_recibo_imputaciones_recibo').on(t.recibo_id),
		index('idx_recibo_imputaciones_factura').on(t.factura_id),
		check('recibo_imputaciones_importe_positivo', sql`${t.importe} > 0`),
		aislamiento()
	]
);
