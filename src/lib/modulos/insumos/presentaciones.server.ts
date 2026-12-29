import { error } from '@sveltejs/kit';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import {
	insumo_presentaciones,
	insumos,
	orden_compra_lineas,
	orden_entrega_lineas
} from '#lib/server/db/schema/index.ts';

export const listarPresentaciones = (ejecutor: Ejecutor) =>
	ejecutor
		.select({
			id: insumo_presentaciones.id,
			insumo_id: insumo_presentaciones.insumo_id,
			nombre: insumo_presentaciones.nombre,
			factor: insumo_presentaciones.factor,
			activo: insumo_presentaciones.activo
		})
		.from(insumo_presentaciones)
		.orderBy(asc(insumo_presentaciones.factor), asc(insumo_presentaciones.nombre));

export async function guardarPresentacionTx(
	tx: Tx,
	{
		id: presentacionId,
		insumo_id,
		...datos
	}: { id?: number; insumo_id: number; nombre: string; factor: number; activo: boolean }
) {
	const [insumo] = await tx
		.select({ id: insumos.id })
		.from(insumos)
		.where(eq(insumos.id, insumo_id))
		.limit(1);
	if (!insumo) error(404, 'Insumo no encontrado');
	const [repetida] = await tx
		.select({ id: insumo_presentaciones.id })
		.from(insumo_presentaciones)
		.where(
			and(
				eq(insumo_presentaciones.insumo_id, insumo_id),
				eq(insumo_presentaciones.nombre, datos.nombre),
				presentacionId ? ne(insumo_presentaciones.id, presentacionId) : undefined
			)
		)
		.limit(1);
	if (repetida) error(400, `Este insumo ya tiene la presentación ${datos.nombre}`);
	if (!presentacionId) {
		await tx.insert(insumo_presentaciones).values({ ...datos, insumo_id });
		return;
	}
	const [guardada] = await tx
		.update(insumo_presentaciones)
		.set(datos)
		.where(
			and(
				eq(insumo_presentaciones.id, presentacionId),
				eq(insumo_presentaciones.insumo_id, insumo_id)
			)
		)
		.returning({ id: insumo_presentaciones.id });
	if (!guardada) error(404, 'Presentación no encontrada');
}

export async function eliminarPresentacionTx(tx: Tx, presentacionId: number) {
	const [usada] = await tx
		.select({ id: orden_compra_lineas.id })
		.from(orden_compra_lineas)
		.where(eq(orden_compra_lineas.presentacion_id, presentacionId))
		.limit(1);
	if (usada) error(400, 'Hay compras con esta presentación: desactivala en lugar de eliminarla');
	const [entregada] = await tx
		.select({ id: orden_entrega_lineas.id })
		.from(orden_entrega_lineas)
		.where(eq(orden_entrega_lineas.presentacion_id, presentacionId))
		.limit(1);
	if (entregada)
		error(400, 'Hay entregas con esta presentación: desactivala en lugar de eliminarla');
	const [eliminada] = await tx
		.delete(insumo_presentaciones)
		.where(eq(insumo_presentaciones.id, presentacionId))
		.returning({ insumo_id: insumo_presentaciones.insumo_id });
	return eliminada?.insumo_id;
}
