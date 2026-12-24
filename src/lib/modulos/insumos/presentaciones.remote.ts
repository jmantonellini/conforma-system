import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { command, query } from '$app/server';
import { and, asc, eq, ne } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	insumo_presentaciones,
	insumos,
	orden_compra_lineas
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { getProveedoresInsumo } from './proveedores.remote';

const id = v.pipe(v.number(), v.integer(), v.minValue(1));

export const getPresentaciones = query(async () =>
	db
		.select({
			id: insumo_presentaciones.id,
			insumo_id: insumo_presentaciones.insumo_id,
			nombre: insumo_presentaciones.nombre,
			factor: insumo_presentaciones.factor,
			activo: insumo_presentaciones.activo
		})
		.from(insumo_presentaciones)
		.orderBy(asc(insumo_presentaciones.factor), asc(insumo_presentaciones.nombre))
);

export const guardarPresentacion = command(
	v.object({
		id: v.optional(id),
		insumo_id: id,
		nombre: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Indicá un nombre'),
			v.maxLength(40, 'El nombre tiene hasta 40 caracteres')
		),
		factor: v.pipe(v.number(), v.minValue(0.0001, 'Indicá cuánto trae')),
		activo: v.optional(v.boolean(), true)
	}),
	async ({ id: presentacionId, insumo_id, ...datos }) => {
		await requirePermission('insumos', 'edit');
		const [insumo] = await db
			.select({ id: insumos.id })
			.from(insumos)
			.where(eq(insumos.id, insumo_id))
			.limit(1);
		if (!insumo) error(404, 'Insumo no encontrado');
		const [repetida] = await db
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
		if (presentacionId) {
			const [guardada] = await db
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
		} else {
			await db.insert(insumo_presentaciones).values({ ...datos, insumo_id });
		}
		getPresentaciones().refresh();
		return { success: true };
	}
);

export const eliminarPresentacion = command(id, async (presentacionId) => {
	await requirePermission('insumos', 'edit');
	const [usada] = await db
		.select({ id: orden_compra_lineas.id })
		.from(orden_compra_lineas)
		.where(eq(orden_compra_lineas.presentacion_id, presentacionId))
		.limit(1);
	if (usada) error(400, 'Hay compras con esta presentación: desactivala en lugar de eliminarla');
	const [eliminada] = await db
		.delete(insumo_presentaciones)
		.where(eq(insumo_presentaciones.id, presentacionId))
		.returning({ insumo_id: insumo_presentaciones.insumo_id });
	getPresentaciones().refresh();
	if (eliminada) getProveedoresInsumo(eliminada.insumo_id).refresh();
	return { success: true };
});
