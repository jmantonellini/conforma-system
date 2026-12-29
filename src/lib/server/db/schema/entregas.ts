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
	uniqueIndex
} from 'drizzle-orm/pg-core';
import { usuarios } from './acceso';
import { actualizado, aislamiento, creado, empresa } from './base';
import { contactos } from './contactos';
import { depositos } from './insumos';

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
		activo: boolean('activo').notNull().default(true),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_lugares_contacto_nombre').on(t.contacto_id, sql`lower(${t.nombre})`),
		index('idx_lugares_empresa').on(t.empresa_id),
		index('idx_lugares_deposito').on(t.deposito_id),
		check('lugares_coordenadas', sql`num_nonnulls(${t.latitud}, ${t.longitud}) in (0, 2)`),
		aislamiento()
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
		aislamiento()
	]
);
