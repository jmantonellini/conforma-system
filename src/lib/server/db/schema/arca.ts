import { sql } from 'drizzle-orm';
import { check, integer, pgTable, serial, text } from 'drizzle-orm/pg-core';
import { usuarios } from './acceso';
import { actualizado, aislamiento, creado, empresa, fecha } from './base';

export const arca_credenciales = pgTable(
	'arca_credenciales',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa().unique(),
		cuit: text('cuit'),
		alias: text('alias'),
		certificado: text('certificado'),
		clave_cifrada: text('clave_cifrada'),
		vence_at: fecha('vence_at'),
		cargado_at: fecha('cargado_at'),
		cargado_por: integer('cargado_por').references(() => usuarios.id, { onDelete: 'set null' }),
		solicitud_csr: text('solicitud_csr'),
		solicitud_clave_cifrada: text('solicitud_clave_cifrada'),
		solicitud_at: fecha('solicitud_at'),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [
		check(
			'arca_credenciales_certificado_completo',
			sql`num_nonnulls(${t.cuit}, ${t.certificado}, ${t.clave_cifrada}, ${t.vence_at}) in (0, 4)`
		),
		check(
			'arca_credenciales_solicitud_completa',
			sql`num_nonnulls(${t.solicitud_csr}, ${t.solicitud_clave_cifrada}) in (0, 2)`
		),
		aislamiento()
	]
);
