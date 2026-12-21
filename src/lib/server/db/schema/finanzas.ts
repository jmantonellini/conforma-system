import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	index,
	integer,
	jsonb,
	pgTable,
	serial,
	text,
	uniqueIndex,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import {
	actualizado,
	aislamiento,
	creado,
	empresa,
	fecha,
	importe,
	porcentaje,
	tipoCambio
} from './base';
import { MONEDAS } from '#lib/utils/moneda.ts';
import {
	CATEGORIAS_COMPRA,
	ESTADOS_CHEQUE,
	IMPUESTOS_RETENCION,
	TIPOS_CHEQUE,
	TIPOS_COMPROBANTE_COMPRA,
	TIPOS_CUENTA,
	TIPOS_MEDIO,
	TIPOS_MEDIO_PAGO,
	TIPOS_MOVIMIENTO,
	type TramoEscala
} from '#lib/modulos/finanzas/tipos.ts';
import { ROLES_CONTABLES, TIPOS_CUENTA_CONTABLE } from '#lib/modulos/finanzas/contabilidad.ts';
import { usuarios } from './acceso';
import { contactos, proveedores } from './contactos';
import { ordenes_compra } from './compras';

const monedaFinanzas = () => text('moneda', { enum: MONEDAS }).notNull().default('ARS');

export const cuentas_contables = pgTable(
	'cuentas_contables',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		codigo: text('codigo').notNull(),
		nombre: text('nombre').notNull(),
		tipo: text('tipo', { enum: TIPOS_CUENTA_CONTABLE }).notNull(),
		padre_id: integer('padre_id').references((): AnyPgColumn => cuentas_contables.id, {
			onDelete: 'restrict'
		}),
		orden: text('orden').notNull().default(''),
		imputable: boolean('imputable').notNull().default(true),
		categoria: text('categoria', { enum: CATEGORIAS_COMPRA }),
		activa: boolean('activa').notNull().default(true),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_cuentas_contables_codigo').on(t.empresa_id, t.codigo),
		index('idx_cuentas_contables_padre').on(t.padre_id),
		aislamiento()
	]
);

export const cuentas_automaticas = pgTable(
	'cuentas_automaticas',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		rol: text('rol', { enum: ROLES_CONTABLES }).notNull(),
		cuenta_contable_id: integer('cuenta_contable_id')
			.references(() => cuentas_contables.id, { onDelete: 'restrict' })
			.notNull()
	},
	(t) => [uniqueIndex('idx_cuentas_automaticas_rol').on(t.empresa_id, t.rol), aislamiento()]
);

export const cuentas_fondos = pgTable(
	'cuentas_fondos',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		nombre: text('nombre').notNull(),
		tipo: text('tipo', { enum: TIPOS_CUENTA }).notNull(),
		moneda: monedaFinanzas(),
		banco: text('banco'),
		numero: text('numero'),
		cbu: text('cbu'),
		alias: text('alias'),
		cuenta_contable_id: integer('cuenta_contable_id').references(() => cuentas_contables.id, {
			onDelete: 'restrict'
		}),
		activa: boolean('activa').notNull().default(true),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_cuentas_fondos_nombre').on(t.empresa_id, t.nombre),
		check('cuentas_fondos_moneda_valida', sql`${t.moneda} IN ('USD', 'ARS')`),
		aislamiento()
	]
);

export const chequeras = pgTable(
	'chequeras',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		cuenta_id: integer('cuenta_id')
			.references(() => cuentas_fondos.id, { onDelete: 'restrict' })
			.notNull(),
		desde: bigint('desde', { mode: 'number' }).notNull(),
		hasta: bigint('hasta', { mode: 'number' }).notNull(),
		inutilizados: bigint('inutilizados', { mode: 'number' })
			.array()
			.notNull()
			.default(sql`'{}'`),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		created_at: creado()
	},
	(t) => [
		index('idx_chequeras_cuenta').on(t.cuenta_id),
		check(
			'chequeras_rango_valido',
			sql`${t.desde} > 0 AND ${t.hasta} >= ${t.desde} AND ${t.hasta} - ${t.desde} < 1000`
		),
		aislamiento()
	]
);

export const recibos = pgTable(
	'recibos',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		numero: integer('numero').notNull(),
		contacto_id: integer('contacto_id')
			.references(() => contactos.id, { onDelete: 'restrict' })
			.notNull(),
		fecha: fecha('fecha').notNull(),
		moneda: monedaFinanzas(),
		tipo_cambio: tipoCambio('tipo_cambio'),
		total: importe('total').notNull(),
		comprobante_externo: text('comprobante_externo'),
		observaciones: text('observaciones'),
		ajuste: boolean('ajuste').notNull().default(false),
		anulado: boolean('anulado').notNull().default(false),
		motivo_anulacion: text('motivo_anulacion'),
		origen_externo: text('origen_externo'),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_recibos_numero').on(t.empresa_id, t.numero),
		uniqueIndex('idx_recibos_origen').on(t.empresa_id, t.origen_externo),
		index('idx_recibos_contacto').on(t.contacto_id),
		check('recibos_total_positivo', sql`${t.total} > 0`),
		check('recibos_moneda_valida', sql`${t.moneda} IN ('USD', 'ARS')`),
		aislamiento()
	]
);

export const cheques = pgTable(
	'cheques',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		tipo: text('tipo', { enum: TIPOS_CHEQUE }).notNull().default('tercero'),
		electronico: boolean('electronico').notNull().default(false),
		banco: text('banco').notNull(),
		numero: text('numero').notNull(),
		librador: text('librador'),
		cuit_librador: text('cuit_librador'),
		fecha_emision: fecha('fecha_emision'),
		fecha_pago: fecha('fecha_pago').notNull(),
		importe: importe('importe').notNull(),
		moneda: monedaFinanzas(),
		estado: text('estado', { enum: ESTADOS_CHEQUE }).notNull().default('en_cartera'),
		fecha_estado: fecha('fecha_estado'),
		contacto_id: integer('contacto_id').references(() => contactos.id, { onDelete: 'set null' }),
		recibo_id: integer('recibo_id').references(() => recibos.id, { onDelete: 'set null' }),
		orden_pago_id: integer('orden_pago_id').references(() => ordenes_pago.id, {
			onDelete: 'set null'
		}),
		proveedor_id: integer('proveedor_id').references(() => proveedores.id, {
			onDelete: 'set null'
		}),
		cuenta_id: integer('cuenta_id').references(() => cuentas_fondos.id, {
			onDelete: 'restrict'
		}),
		reemplaza_a_id: integer('reemplaza_a_id'),
		observaciones: text('observaciones'),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		index('idx_cheques_estado').on(t.estado, t.fecha_pago),
		index('idx_cheques_recibo').on(t.recibo_id),
		check('cheques_importe_positivo', sql`${t.importe} > 0`),
		aislamiento()
	]
);

export const recibo_medios = pgTable(
	'recibo_medios',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		recibo_id: integer('recibo_id')
			.references(() => recibos.id, { onDelete: 'cascade' })
			.notNull(),
		tipo: text('tipo', { enum: TIPOS_MEDIO }).notNull(),
		importe: importe('importe').notNull(),
		cuenta_id: integer('cuenta_id').references(() => cuentas_fondos.id, {
			onDelete: 'restrict'
		}),
		cheque_id: integer('cheque_id').references(() => cheques.id, { onDelete: 'restrict' }),
		impuesto: text('impuesto', { enum: IMPUESTOS_RETENCION }),
		certificado: text('certificado'),
		detalle: text('detalle')
	},
	(t) => [
		index('idx_recibo_medios_recibo').on(t.recibo_id),
		check('recibo_medios_importe_positivo', sql`${t.importe} > 0`),
		aislamiento()
	]
);

export const movimientos_fondos = pgTable(
	'movimientos_fondos',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		cuenta_id: integer('cuenta_id')
			.references(() => cuentas_fondos.id, { onDelete: 'restrict' })
			.notNull(),
		fecha: fecha('fecha').notNull(),
		importe: importe('importe').notNull(),
		tipo: text('tipo', { enum: TIPOS_MOVIMIENTO }).notNull(),
		descripcion: text('descripcion'),
		recibo_id: integer('recibo_id').references(() => recibos.id, { onDelete: 'restrict' }),
		orden_pago_id: integer('orden_pago_id').references(() => ordenes_pago.id, {
			onDelete: 'restrict'
		}),
		cheque_id: integer('cheque_id').references(() => cheques.id, { onDelete: 'restrict' }),
		contrapartida_id: integer('contrapartida_id'),
		cuenta_contable_id: integer('cuenta_contable_id').references(() => cuentas_contables.id, {
			onDelete: 'restrict'
		}),
		conciliado: boolean('conciliado').notNull().default(false),
		fecha_conciliacion: fecha('fecha_conciliacion'),
		referencia_extracto: text('referencia_extracto'),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		created_at: creado()
	},
	(t) => [
		index('idx_movimientos_fondos_cuenta').on(t.cuenta_id, t.fecha),
		uniqueIndex('idx_movimientos_fondos_extracto').on(t.cuenta_id, t.referencia_extracto),
		index('idx_movimientos_fondos_recibo').on(t.recibo_id),
		index('idx_movimientos_fondos_cheque').on(t.cheque_id),
		check('movimientos_fondos_importe_no_cero', sql`${t.importe} <> 0`),
		aislamiento()
	]
);

export const regimenes_retencion = pgTable(
	'regimenes_retencion',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		codigo: text('codigo').notNull(),
		descripcion: text('descripcion').notNull(),
		minimo_no_sujeto: importe('minimo_no_sujeto').notNull().default(0),
		alicuota_inscripto: porcentaje('alicuota_inscripto').notNull().default(0),
		alicuota_no_inscripto: porcentaje('alicuota_no_inscripto').notNull().default(0),
		escala: jsonb('escala').$type<TramoEscala[]>(),
		minimo_retencion: importe('minimo_retencion').notNull().default(0),
		activo: boolean('activo').notNull().default(true),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [uniqueIndex('idx_regimenes_retencion_codigo').on(t.empresa_id, t.codigo), aislamiento()]
);

export const comprobantes_compra = pgTable(
	'comprobantes_compra',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		proveedor_id: integer('proveedor_id')
			.references(() => proveedores.id, { onDelete: 'restrict' })
			.notNull(),
		tipo: text('tipo', { enum: TIPOS_COMPROBANTE_COMPRA }).notNull(),
		punto_venta: integer('punto_venta'),
		numero: integer('numero'),
		fecha: fecha('fecha').notNull(),
		fecha_vencimiento: fecha('fecha_vencimiento'),
		moneda: monedaFinanzas(),
		tipo_cambio: tipoCambio('tipo_cambio'),
		neto_gravado: importe('neto_gravado').notNull().default(0),
		iva_21: importe('iva_21').notNull().default(0),
		iva_105: importe('iva_105').notNull().default(0),
		iva_27: importe('iva_27').notNull().default(0),
		no_gravado: importe('no_gravado').notNull().default(0),
		exento: importe('exento').notNull().default(0),
		percepcion_iva: importe('percepcion_iva').notNull().default(0),
		percepcion_iibb: importe('percepcion_iibb').notNull().default(0),
		otros_impuestos: importe('otros_impuestos').notNull().default(0),
		total: importe('total').notNull(),
		categoria: text('categoria', { enum: CATEGORIAS_COMPRA }).notNull().default('otros'),
		descripcion: text('descripcion'),
		regimen_ganancias: text('regimen_ganancias'),
		orden_compra_id: integer('orden_compra_id').references(() => ordenes_compra.id, {
			onDelete: 'set null'
		}),
		saldo_inicial: boolean('saldo_inicial').notNull().default(false),
		pagado_previo: importe('pagado_previo').notNull().default(0),
		origen_externo: text('origen_externo'),
		anulado: boolean('anulado').notNull().default(false),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_comprobantes_compra_numero')
			.on(t.empresa_id, t.proveedor_id, t.tipo, t.punto_venta, t.numero)
			.where(sql`not ${t.anulado}`),
		index('idx_comprobantes_compra_proveedor').on(t.proveedor_id, t.fecha),
		index('idx_comprobantes_compra_orden').on(t.orden_compra_id),
		uniqueIndex('idx_comprobantes_compra_origen').on(t.empresa_id, t.origen_externo),
		check('comprobantes_compra_total_positivo', sql`${t.total} > 0`),
		aislamiento()
	]
);

export const comprobante_compra_cuentas = pgTable(
	'comprobante_compra_cuentas',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		comprobante_id: integer('comprobante_id')
			.references(() => comprobantes_compra.id, { onDelete: 'cascade' })
			.notNull(),
		cuenta_contable_id: integer('cuenta_contable_id')
			.references(() => cuentas_contables.id, { onDelete: 'restrict' })
			.notNull(),
		importe: importe('importe').notNull()
	},
	(t) => [
		uniqueIndex('idx_comprobante_compra_cuentas_unica').on(t.comprobante_id, t.cuenta_contable_id),
		index('idx_comprobante_compra_cuentas_cuenta').on(t.cuenta_contable_id),
		check('comprobante_compra_cuentas_importe_positivo', sql`${t.importe} > 0`),
		aislamiento()
	]
);

export const ordenes_pago = pgTable(
	'ordenes_pago',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		numero: integer('numero').notNull(),
		proveedor_id: integer('proveedor_id')
			.references(() => proveedores.id, { onDelete: 'restrict' })
			.notNull(),
		fecha: fecha('fecha').notNull(),
		moneda: monedaFinanzas(),
		total: importe('total').notNull(),
		base_ganancias: importe('base_ganancias').notNull().default(0),
		regimen_ganancias: text('regimen_ganancias'),
		observaciones: text('observaciones'),
		origen_externo: text('origen_externo'),
		anulado: boolean('anulado').notNull().default(false),
		motivo_anulacion: text('motivo_anulacion'),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_ordenes_pago_numero').on(t.empresa_id, t.numero),
		uniqueIndex('idx_ordenes_pago_origen').on(t.empresa_id, t.origen_externo),
		index('idx_ordenes_pago_proveedor').on(t.proveedor_id, t.fecha),
		check('ordenes_pago_total_positivo', sql`${t.total} > 0`),
		aislamiento()
	]
);

export const orden_pago_medios = pgTable(
	'orden_pago_medios',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		orden_pago_id: integer('orden_pago_id')
			.references(() => ordenes_pago.id, { onDelete: 'cascade' })
			.notNull(),
		tipo: text('tipo', { enum: TIPOS_MEDIO_PAGO }).notNull(),
		importe: importe('importe').notNull(),
		cuenta_id: integer('cuenta_id').references(() => cuentas_fondos.id, {
			onDelete: 'restrict'
		}),
		cheque_id: integer('cheque_id').references(() => cheques.id, { onDelete: 'restrict' }),
		regimen: text('regimen'),
		base_imponible: importe('base_imponible'),
		certificado: integer('certificado'),
		detalle: text('detalle')
	},
	(t) => [
		index('idx_orden_pago_medios_orden').on(t.orden_pago_id),
		uniqueIndex('idx_orden_pago_medios_certificado').on(t.empresa_id, t.certificado),
		check('orden_pago_medios_importe_positivo', sql`${t.importe} > 0`),
		aislamiento()
	]
);

export const orden_pago_imputaciones = pgTable(
	'orden_pago_imputaciones',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		orden_pago_id: integer('orden_pago_id')
			.references(() => ordenes_pago.id, { onDelete: 'cascade' })
			.notNull(),
		comprobante_id: integer('comprobante_id')
			.references(() => comprobantes_compra.id, { onDelete: 'restrict' })
			.notNull(),
		importe: importe('importe').notNull()
	},
	(t) => [
		index('idx_orden_pago_imputaciones_orden').on(t.orden_pago_id),
		index('idx_orden_pago_imputaciones_comprobante').on(t.comprobante_id),
		check('orden_pago_imputaciones_importe_positivo', sql`${t.importe} > 0`),
		aislamiento()
	]
);
