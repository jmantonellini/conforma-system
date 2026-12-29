import { error } from '@sveltejs/kit';
import { and, asc, count, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { contactos, envios, pedidos, transportistas } from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { RETIRA_EN_FABRICA } from '#lib/modulos/ventas/trabajo.ts';

const mismoNombre = (columna: typeof transportistas.nombre, nombre: string) =>
	sql`lower(${columna}) = lower(${nombre})`;

export const esRetiraEnFabrica = (nombre: string) =>
	nombre.toLowerCase() === RETIRA_EN_FABRICA.toLowerCase();

export async function nombresTransportistas(ejecutor: Ejecutor) {
	const filas = await ejecutor
		.select({ nombre: transportistas.nombre })
		.from(transportistas)
		.where(eq(transportistas.activo, true))
		.orderBy(asc(transportistas.nombre));
	return filas.map((fila) => fila.nombre).filter((nombre) => !esRetiraEnFabrica(nombre));
}

export function transportistasGestion(ejecutor: Ejecutor) {
	return ejecutor
		.select({
			id: transportistas.id,
			nombre: transportistas.nombre,
			activo: transportistas.activo,
			envios: count(envios.id)
		})
		.from(transportistas)
		.leftJoin(envios, eq(envios.transportista_id, transportistas.id))
		.where(sql`lower(${transportistas.nombre}) <> lower(${RETIRA_EN_FABRICA})`)
		.groupBy(transportistas.id)
		.orderBy(asc(transportistas.nombre));
}

export async function activarOCrearTransportista(ejecutor: Ejecutor, nombre: string) {
	const [existente] = await ejecutor
		.select({
			id: transportistas.id,
			nombre: transportistas.nombre,
			activo: transportistas.activo
		})
		.from(transportistas)
		.where(mismoNombre(transportistas.nombre, nombre))
		.limit(1);
	if (existente) {
		if (!existente.activo) {
			await ejecutor
				.update(transportistas)
				.set({ activo: true })
				.where(eq(transportistas.id, existente.id));
		}
		return { id: existente.id, nombre: existente.nombre, creado: false };
	}
	const [nuevo] = await ejecutor
		.insert(transportistas)
		.values({ nombre })
		.returning({ id: transportistas.id });
	return { id: nuevo.id, nombre, creado: true };
}

export async function renombrarTransportistaTx(tx: Tx, id: number, nombre: string) {
	const [actual] = await tx
		.select({ nombre: transportistas.nombre })
		.from(transportistas)
		.where(eq(transportistas.id, id))
		.for('update');
	if (!actual) error(404, 'Transportista no encontrado');
	const [repetido] = await tx
		.select({ id: transportistas.id })
		.from(transportistas)
		.where(and(ne(transportistas.id, id), mismoNombre(transportistas.nombre, nombre)))
		.limit(1);
	if (repetido) error(409, `Ya existe un transportista llamado ${nombre}`);
	await tx.update(transportistas).set({ nombre }).where(eq(transportistas.id, id));
	await tx
		.update(contactos)
		.set({ entrega_transportista: nombre })
		.where(sql`lower(${contactos.entrega_transportista}) = lower(${actual.nombre})`);
	await tx
		.update(pedidos)
		.set({ entrega_transportista: nombre })
		.where(sql`lower(${pedidos.entrega_transportista}) = lower(${actual.nombre})`);
}

export async function fijarActivoTransportista(ejecutor: Ejecutor, id: number, activo: boolean) {
	const [actualizado] = await ejecutor
		.update(transportistas)
		.set({ activo })
		.where(eq(transportistas.id, id))
		.returning({ id: transportistas.id });
	if (!actualizado) error(404, 'Transportista no encontrado');
}
