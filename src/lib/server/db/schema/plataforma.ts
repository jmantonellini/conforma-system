import { bigint, index, integer, pgTable, serial, text } from 'drizzle-orm/pg-core';
import { ESTADOS_SUSCRIPCION } from '#lib/modulos/suscripcion/reglas.ts';
import { actualizado, aislamiento, creado, empresa, fecha, importe } from './base';

export const suscripciones = pgTable(
	'suscripciones',
	{
		id: serial('id').primaryKey(),
		empresa_id: empresa().unique(),
		estado: text('estado', { enum: ESTADOS_SUSCRIPCION }).notNull().default('prueba'),
		precio_mensual: importe('precio_mensual').notNull(),
		prueba_hasta: fecha('prueba_hasta'),
		pagado_hasta: fecha('pagado_hasta'),
		email_pagador: text('email_pagador'),
		mp_preapproval_id: text('mp_preapproval_id').unique(),
		mp_estado: text('mp_estado'),
		mp_proximo_cobro: fecha('mp_proximo_cobro'),
		sincronizada_at: fecha('sincronizada_at'),
		created_at: creado(),
		updated_at: actualizado()
	},
	() => [aislamiento()]
);

export const cobros_suscripcion = pgTable(
	'cobros_suscripcion',
	{
		id: serial('id').primaryKey(),
		suscripcion_id: integer('suscripcion_id')
			.notNull()
			.references(() => suscripciones.id, { onDelete: 'cascade' }),
		mp_cobro_id: bigint('mp_cobro_id', { mode: 'number' }).notNull().unique(),
		mp_pago_id: bigint('mp_pago_id', { mode: 'number' }),
		estado: text('estado').notNull(),
		estado_pago: text('estado_pago'),
		monto: importe('monto').notNull(),
		fecha_debito: fecha('fecha_debito'),
		meses_acreditados: integer('meses_acreditados').notNull().default(0),
		created_at: creado(),
		updated_at: actualizado()
	},
	(t) => [index('idx_cobros_suscripcion').on(t.suscripcion_id)]
);
