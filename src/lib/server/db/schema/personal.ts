import { sql } from 'drizzle-orm';
import { boolean, pgTable, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { aislamiento, creado, empresa } from './base';

const columnas = () => ({
	id: serial('id').primaryKey(),
	empresa_id: empresa(),
	nombre: text('nombre').notNull(),
	activo: boolean('activo').notNull().default(true),
	created_at: creado()
});

export const departamentos = pgTable('departamentos', columnas(), (t) => [
	uniqueIndex('idx_departamentos_empresa_nombre').on(t.empresa_id, sql`lower(${t.nombre})`),
	aislamiento()
]);

export const puestos = pgTable('puestos', columnas(), (t) => [
	uniqueIndex('idx_puestos_empresa_nombre').on(t.empresa_id, sql`lower(${t.nombre})`),
	aislamiento()
]);
