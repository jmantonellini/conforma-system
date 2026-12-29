import { error } from '@sveltejs/kit';
import { asc, eq, getTableColumns, inArray } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import {
	cotizaciones,
	estados,
	pedidos,
	transiciones_estado,
	unidades_fabricacion,
	type FlujoEstado
} from '#lib/server/db/schema/index.ts';

const ENTIDADES_POR_FLUJO = {
	cotizacion: { columna: cotizaciones.estado_id, nombre: 'cotizaciones' },
	pedido: { columna: pedidos.estado_id, nombre: 'pedidos' },
	fabricacion: { columna: unidades_fabricacion.estado_id, nombre: 'unidades de fabricación' }
} as const;

export function listarTransicionesTx(tx: Ejecutor, flujo: FlujoEstado) {
	return tx
		.select(getTableColumns(transiciones_estado))
		.from(transiciones_estado)
		.innerJoin(estados, eq(estados.id, transiciones_estado.estado_origen_id))
		.where(eq(estados.flujo, flujo))
		.orderBy(asc(transiciones_estado.estado_origen_id), asc(transiciones_estado.estado_destino_id));
}

export async function guardarEstadoTx(
	tx: Ejecutor,
	{ id, ...data }: Omit<typeof estados.$inferInsert, 'empresa_id' | 'created_at'>
) {
	const [estado] = id
		? await tx.update(estados).set(data).where(eq(estados.id, id)).returning()
		: await tx.insert(estados).values(data).returning();
	return estado;
}

export async function eliminarEstadoTx(tx: Ejecutor, id: number) {
	const [estado] = await tx.select().from(estados).where(eq(estados.id, id)).limit(1);
	if (!estado) error(404, 'Estado no encontrado');

	const { columna, nombre } = ENTIDADES_POR_FLUJO[estado.flujo];
	const [enUso] = await tx
		.select({ id: columna })
		.from(columna.table)
		.where(eq(columna, id))
		.limit(1);
	if (enUso) error(409, `No se puede eliminar: hay ${nombre} en este estado.`);

	await tx.delete(estados).where(eq(estados.id, id));
	return estado.flujo;
}

export async function crearTransicionTx(tx: Ejecutor, origenId: number, destinoId: number) {
	if (origenId === destinoId) error(400, 'El estado de origen y destino deben ser distintos.');
	const flujo = await tx.transaction((t) => flujoDeTransicionTx(t, origenId, destinoId));

	const [transicion] = await tx
		.insert(transiciones_estado)
		.values({ estado_origen_id: origenId, estado_destino_id: destinoId })
		.onConflictDoNothing()
		.returning();
	if (!transicion) error(409, 'Esa transición ya existe.');
	return { flujo, transicion };
}

export async function flujoDeTransicionTx(tx: Tx, origenId: number, destinoId: number) {
	const filas = await tx
		.select({ flujo: estados.flujo })
		.from(estados)
		.where(inArray(estados.id, [origenId, destinoId]));
	if (filas.length !== 2) error(404, 'Estado no encontrado');
	if (filas[0].flujo !== filas[1].flujo) error(400, 'Los estados deben pertenecer al mismo flujo.');
	return filas[0].flujo;
}
