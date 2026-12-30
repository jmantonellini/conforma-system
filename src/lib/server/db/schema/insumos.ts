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
	uuid,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import { MONEDAS } from '#lib/utils/moneda.ts';
import {
	actualizado,
	aislamiento,
	cantidad,
	creado,
	empresa,
	fecha,
	porcentaje,
	precioUnitario,
	limiteSede
} from './base';
import { sedes } from './sedes';
import { empleados, usuarios } from './acceso';
import { proveedores } from './contactos';
import { ordenes_entrega } from './entregas';
import { ordenes_fabricacion } from './fabricacion';

export const tipos_insumo = pgTable(
	'tipos_insumo',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		codigo: text('codigo').notNull(),
		nombre: text('nombre').notNull(),
		controla_stock: boolean('controla_stock').notNull().default(true),
		activo: boolean('activo').default(true),
		created_at: creado()
	},
	(t) => [
		uniqueIndex('idx_tipos_insumo_empresa_codigo').on(t.empresa_id, t.codigo),
		uniqueIndex('idx_tipos_insumo_empresa_nombre').on(t.empresa_id, t.nombre),
		aislamiento()
	]
);

export const unidades_medida = pgTable(
	'unidades_medida',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		codigo: text('codigo').notNull(),
		nombre: text('nombre').notNull(),
		dimension: text('dimension').notNull(),
		activo: boolean('activo').default(true),
		created_at: creado()
	},
	(t) => [
		uniqueIndex('idx_unidades_medida_empresa_codigo').on(t.empresa_id, t.codigo),
		uniqueIndex('idx_unidades_medida_empresa_nombre').on(t.empresa_id, t.nombre),
		aislamiento()
	]
);

export const categorias_insumos = pgTable(
	'categorias_insumos',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		nombre: text('nombre').notNull(),
		descripcion: text('descripcion'),
		padre_id: integer('padre_id').references((): AnyPgColumn => categorias_insumos.id, {
			onDelete: 'set null'
		}),
		activo: boolean('activo').default(true),
		created_at: creado()
	},
	() => [aislamiento()]
);

export const depositos = pgTable(
	'depositos',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		codigo: text('codigo').notNull(),
		nombre: text('nombre').notNull(),
		direccion: text('direccion'),
		sede_id: integer('sede_id').references(() => sedes.id, { onDelete: 'restrict' }),
		predeterminado: boolean('predeterminado').notNull().default(false),
		activo: boolean('activo').notNull().default(true),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_depositos_empresa_codigo').on(t.empresa_id, t.codigo),
		uniqueIndex('idx_depositos_empresa_nombre').on(t.empresa_id, t.nombre),
		uniqueIndex('idx_depositos_predeterminado')
			.on(t.empresa_id)
			.where(sql`${t.predeterminado}`),
		check('depositos_predeterminado_activo', sql`NOT ${t.predeterminado} OR ${t.activo}`),
		aislamiento(),
		limiteSede('sede_id = (select sede_actual())')
	]
);

export const TIPOS_MOVIMIENTO_INSUMO = [
	'ingreso',
	'consumo',
	'ajuste_entrada',
	'ajuste_salida',
	'transferencia_entrada',
	'transferencia_salida'
] as const;

export const grupos_reposicion = pgTable(
	'grupos_reposicion',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		nombre: text('nombre').notNull(),
		unidad_id: integer('unidad_id').references(() => unidades_medida.id, { onDelete: 'restrict' }),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [uniqueIndex('idx_grupos_reposicion_nombre').on(t.empresa_id, t.nombre), aislamiento()]
);

export const insumos = pgTable(
	'insumos',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		codigo: text('codigo').notNull(),
		nombre: text('nombre').notNull(),
		marca: text('marca'),
		variante: text('variante'),
		proveedor_id: integer('proveedor_id').references(() => proveedores.id, {
			onDelete: 'set null'
		}),
		tipo_id: integer('tipo_id').references(() => tipos_insumo.id, { onDelete: 'restrict' }),
		categoria_id: integer('categoria_id').references(() => categorias_insumos.id, {
			onDelete: 'set null'
		}),
		unidad_id: integer('unidad_id').references(() => unidades_medida.id, { onDelete: 'restrict' }),
		grupo_reposicion_id: integer('grupo_reposicion_id').references(() => grupos_reposicion.id, {
			onDelete: 'set null'
		}),
		costo_unitario: precioUnitario('costo_unitario').notNull().default(0),
		flete_porcentaje: porcentaje('flete_porcentaje').notNull().default(0),
		imagen_key: text('imagen_key'),
		activo: boolean('activo').default(true),
		observaciones: text('observaciones'),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_insumos_empresa_codigo').on(t.empresa_id, t.codigo),
		index('idx_insumos_grupo_reposicion').on(t.grupo_reposicion_id),
		aislamiento()
	]
);

export const reglas_reposicion = pgTable(
	'reglas_reposicion',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		deposito_id: integer('deposito_id')
			.references(() => depositos.id, { onDelete: 'cascade' })
			.notNull(),
		insumo_id: integer('insumo_id').references(() => insumos.id, { onDelete: 'cascade' }),
		grupo_id: integer('grupo_id').references(() => grupos_reposicion.id, { onDelete: 'cascade' }),
		minimo: cantidad('minimo').notNull(),
		maximo: cantidad('maximo').notNull(),
		multiplo: cantidad('multiplo').notNull().default(1),
		avisada_at: fecha('avisada_at'),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_reglas_reposicion_insumo').on(t.insumo_id, t.deposito_id),
		uniqueIndex('idx_reglas_reposicion_grupo').on(t.grupo_id, t.deposito_id),
		index('idx_reglas_reposicion_deposito').on(t.deposito_id),
		check('reglas_reposicion_un_destino', sql`num_nonnulls(${t.insumo_id}, ${t.grupo_id}) = 1`),
		check(
			'reglas_reposicion_limites',
			sql`${t.minimo} > 0 AND ${t.maximo} >= ${t.minimo} AND ${t.multiplo} > 0`
		),
		aislamiento(),
		limiteSede('deposito_id in (select id from depositos)')
	]
);

export const insumo_presentaciones = pgTable(
	'insumo_presentaciones',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		insumo_id: integer('insumo_id')
			.references(() => insumos.id, { onDelete: 'cascade' })
			.notNull(),
		nombre: text('nombre').notNull(),
		factor: cantidad('factor').notNull(),
		activo: boolean('activo').notNull().default(true),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_insumo_presentaciones_nombre').on(t.empresa_id, t.insumo_id, t.nombre),
		index('idx_insumo_presentaciones_insumo').on(t.insumo_id),
		check('insumo_presentaciones_factor_positivo', sql`${t.factor} > 0`),
		aislamiento()
	]
);

export const insumo_proveedores = pgTable(
	'insumo_proveedores',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		insumo_id: integer('insumo_id')
			.references(() => insumos.id, { onDelete: 'cascade' })
			.notNull(),
		proveedor_id: integer('proveedor_id')
			.references(() => proveedores.id, { onDelete: 'cascade' })
			.notNull(),
		codigo_proveedor: text('codigo_proveedor'),
		presentacion_id: integer('presentacion_id').references(() => insumo_presentaciones.id, {
			onDelete: 'set null'
		}),
		ultimo_precio: precioUnitario('ultimo_precio'),
		moneda: text('moneda', { enum: MONEDAS }).notNull().default('ARS'),
		ultima_compra: fecha('ultima_compra'),
		preferido: boolean('preferido').notNull().default(false),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_insumo_proveedores_unico').on(t.empresa_id, t.insumo_id, t.proveedor_id),
		uniqueIndex('idx_insumo_proveedores_preferido')
			.on(t.insumo_id)
			.where(sql`${t.preferido}`),
		index('idx_insumo_proveedores_proveedor').on(t.proveedor_id),
		index('idx_insumo_proveedores_presentacion').on(t.presentacion_id),
		check('insumo_proveedores_precio_valido', sql`${t.ultimo_precio} >= 0`),
		aislamiento()
	]
);

export const lotes_consumo = pgTable(
	'lotes_consumo',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		empleado_id: integer('empleado_id')
			.references(() => empleados.id, { onDelete: 'restrict' })
			.notNull(),
		orden_fabricacion_id: integer('orden_fabricacion_id').references(() => ordenes_fabricacion.id, {
			onDelete: 'restrict'
		}),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		motivo: text('motivo').notNull(),
		created_at: creado()
	},
	(t) => [
		index('idx_lotes_consumo_orden').on(t.orden_fabricacion_id),
		index('idx_lotes_consumo_fecha').on(t.created_at),
		aislamiento()
	]
);

export const movimientos_insumos = pgTable(
	'movimientos_insumos',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		insumo_id: integer('insumo_id')
			.references(() => insumos.id, { onDelete: 'restrict' })
			.notNull(),
		tipo: text('tipo', { enum: TIPOS_MOVIMIENTO_INSUMO }).notNull(),
		deposito_id: integer('deposito_id')
			.references(() => depositos.id, { onDelete: 'restrict' })
			.notNull(),
		transferencia_id: uuid('transferencia_id'),
		fuente: text('fuente', { enum: ['manual', 'receta'] })
			.notNull()
			.default('manual'),
		cantidad: cantidad('cantidad').notNull(),
		orden_fabricacion_id: integer('orden_fabricacion_id').references(() => ordenes_fabricacion.id, {
			onDelete: 'restrict'
		}),
		orden_entrega_id: integer('orden_entrega_id').references(
			(): AnyPgColumn => ordenes_entrega.id,
			{ onDelete: 'restrict' }
		),
		empleado_id: integer('empleado_id')
			.references(() => empleados.id, { onDelete: 'restrict' })
			.notNull(),
		usuario_id: integer('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
		lote_id: integer('lote_id').references(() => lotes_consumo.id, { onDelete: 'restrict' }),
		motivo: text('motivo').notNull(),
		created_at: creado()
	},
	(t) => [
		index('idx_movimientos_insumos_lote').on(t.lote_id),
		check('movimientos_insumos_cantidad_positiva', sql`${t.cantidad} > 0`),
		check('movimientos_insumos_motivo_requerido', sql`length(trim(${t.motivo})) > 0`),
		check(
			'movimientos_insumos_fuente_receta_valida',
			sql`${t.fuente} <> 'receta' OR (${t.tipo} = 'consumo' AND ${t.orden_fabricacion_id} IS NOT NULL)`
		),
		uniqueIndex('idx_movimientos_insumos_receta_unica')
			.on(t.orden_fabricacion_id, t.insumo_id)
			.where(sql`${t.fuente} = 'receta'`),
		index('idx_movimientos_insumos_insumo_fecha').on(t.insumo_id, t.created_at),
		index('idx_movimientos_insumos_insumo_deposito').on(t.insumo_id, t.deposito_id),
		index('idx_movimientos_insumos_transferencia').on(t.transferencia_id),
		check(
			'movimientos_insumos_transferencia_valida',
			sql`(${t.tipo} IN ('transferencia_entrada', 'transferencia_salida')) = (${t.transferencia_id} IS NOT NULL)`
		),
		index('idx_movimientos_insumos_orden').on(t.orden_fabricacion_id),
		index('idx_movimientos_insumos_entrega').on(t.orden_entrega_id),
		aislamiento(),
		limiteSede('deposito_id in (select id from depositos)')
	]
);

export const nombreInsumo = sql<string>`concat_ws(' · ', ${insumos.nombre}, ${insumos.marca}, ${insumos.variante})`;
export const unidadInsumo = sql<string>`coalesce((select ${unidades_medida.codigo} from ${unidades_medida} where ${unidades_medida.id} = ${insumos.unidad_id}), 'unidad')`;
export const tipoInsumo = sql<string>`coalesce((select ${tipos_insumo.codigo} from ${tipos_insumo} where ${tipos_insumo.id} = ${insumos.tipo_id}), 'material')`;
export const controlaStockInsumo = sql<boolean>`coalesce((select ${tipos_insumo.controla_stock} from ${tipos_insumo} where ${tipos_insumo.id} = ${insumos.tipo_id}), true)`;
