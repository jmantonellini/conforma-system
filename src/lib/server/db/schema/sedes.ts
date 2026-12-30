import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { actualizado, aislamiento, creado, empresa, limiteSede } from './base';

export const sedes = pgTable(
	'sedes',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa(),
		nombre: text('nombre').notNull(),
		direccion: text('direccion'),
		punto_venta: integer('punto_venta'),
		activo: boolean('activo').notNull().default(true),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		uniqueIndex('idx_sedes_empresa_nombre').on(t.empresa_id, sql`lower(${t.nombre})`),
		uniqueIndex('idx_sedes_empresa_punto_venta').on(t.empresa_id, t.punto_venta),
		check('sedes_punto_venta_valido', sql`${t.punto_venta} between 1 and 99998`),
		aislamiento(),
		limiteSede('id = (select sede_actual())')
	]
);
