import { sql } from 'drizzle-orm';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { MODALIDADES_ENTREGA, TIPOS_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';
import { TODOS_LOS_MODULOS } from '#lib/modulos/configuracion/modulos.ts';
import {
	boolean,
	integer,
	numeric,
	pgPolicy,
	pgTable,
	serial,
	text,
	timestamp
} from 'drizzle-orm/pg-core';

export const fecha = (nombre: string) => timestamp(nombre, { withTimezone: true, mode: 'date' });
export const creado = () => fecha('created_at').defaultNow();
export const actualizado = () => fecha('updated_at').$onUpdate(() => new Date());

export const importe = (nombre: string) =>
	numeric(nombre, { precision: 14, scale: 2, mode: 'number' });
export const precioUnitario = (nombre: string) =>
	numeric(nombre, { precision: 14, scale: 4, mode: 'number' });
export const porcentaje = (nombre: string) =>
	numeric(nombre, { precision: 7, scale: 4, mode: 'number' });
export const cantidad = (nombre: string) =>
	numeric(nombre, { precision: 14, scale: 4, mode: 'number' });
export const tipoCambio = (nombre: string) =>
	numeric(nombre, { precision: 14, scale: 4, mode: 'number' });

export const datosEntrega = () => ({
	entrega_transportista: text('entrega_transportista'),
	entrega_direccion: text('entrega_direccion'),
	entrega_localidad: text('entrega_localidad'),
	entrega_recibe: text('entrega_recibe'),
	entrega_telefono: text('entrega_telefono'),
	entrega_modalidad: text('entrega_modalidad', { enum: MODALIDADES_ENTREGA }),
	entrega_provincia: text('entrega_provincia'),
	entrega_codigo_postal: text('entrega_codigo_postal'),
	entrega_indicaciones: text('entrega_indicaciones'),
	entrega_consumidor_final: boolean('entrega_consumidor_final').notNull().default(false)
});

export const tipoTrabajo = () =>
	text('tipo_trabajo', { enum: TIPOS_TRABAJO }).notNull().default('fabricacion');

export const moneda = () => text('moneda', { enum: MONEDAS }).notNull().default('USD');

export const empresas = pgTable('empresas', {
	id: serial('id').primaryKey(),
	razon_social: text('razon_social').notNull(),
	subdominio: text('subdominio').unique(),
	cuit: text('cuit').unique(),
	direccion: text('direccion'),
	telefono: text('telefono'),
	email: text('email'),
	logo_key: text('logo_url'),
	color_marca: text('color_marca'),
	ingresos_brutos: text('ingresos_brutos'),
	inicio_actividades: fecha('inicio_actividades'),
	punto_venta_fe: integer('punto_venta_fe'),
	condiciones_cotizacion: text('condiciones_cotizacion'),
	modulos: text('modulos').array().notNull().default(TODOS_LOS_MODULOS),
	facturacion: text('facturacion', { enum: ['suscripcion', 'exenta'] })
		.notNull()
		.default('suscripcion'),
	created_at: creado(),
	updated_at: actualizado()
});

export const empresaActual = sql`empresa_actual()`;

export const empresa = () =>
	integer('empresa_id')
		.notNull()
		.default(empresaActual)
		.references(() => empresas.id, { onDelete: 'restrict' });

export const aislamiento = () =>
	pgPolicy('aislamiento_empresa', {
		for: 'all',
		using: sql`empresa_id = (select empresa_actual())`,
		withCheck: sql`empresa_id = (select empresa_actual())`
	});

export const limiteSede = (condicion: string) =>
	pgPolicy('limite_sede', {
		as: 'restrictive',
		for: 'all',
		using: sql.raw(`(select sede_actual()) is null or ${condicion}`)
	});
