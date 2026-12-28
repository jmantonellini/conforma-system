import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import {
	insumos,
	plantilla_insumos_items,
	plantillas_insumos,
	nombreInsumo,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { PlantillaInsumosSchema } from './plantillas.schema';

export const getPlantillasInsumos = query(async () => {
	const user = await requirePermission('cotizaciones', 'view');
	const conImportes = await puedeVerImportes(user, 'cotizaciones');
	const plantillas = await db
		.select({
			id: plantillas_insumos.id,
			nombre: plantillas_insumos.nombre,
			descripcion: plantillas_insumos.descripcion
		})
		.from(plantillas_insumos)
		.orderBy(asc(plantillas_insumos.nombre));
	const items = await db
		.select({
			plantilla_id: plantilla_insumos_items.plantilla_id,
			id: insumos.id,
			codigo: insumos.codigo,
			nombre: nombreInsumo,
			unidad: unidadInsumo,
			costo_unitario: insumos.costo_unitario,
			activo: insumos.activo,
			cantidad: plantilla_insumos_items.cantidad
		})
		.from(plantilla_insumos_items)
		.innerJoin(insumos, eq(insumos.id, plantilla_insumos_items.insumo_id))
		.orderBy(asc(plantilla_insumos_items.orden));
	return plantillas.map((plantilla) => ({
		...plantilla,
		items: items
			.filter((item) => item.plantilla_id === plantilla.id)
			.map((item) => ({
				id: item.id,
				codigo: item.codigo,
				nombre: item.nombre,
				unidad: item.unidad,
				costo_unitario: conImportes ? item.costo_unitario : null,
				activo: item.activo !== false,
				cantidad: item.cantidad
			}))
	}));
});

export const guardarPlantillaInsumos = command(
	PlantillaInsumosSchema,
	async ({ id, nombre, descripcion, items }) => {
		await requirePermission('cotizaciones', id ? 'edit' : 'create');
		const plantillaId = await db.transaction(async (tx) => {
			const [repetida] = await tx
				.select({ id: plantillas_insumos.id })
				.from(plantillas_insumos)
				.where(
					and(eq(plantillas_insumos.nombre, nombre), id ? ne(plantillas_insumos.id, id) : undefined)
				)
				.limit(1);
			if (repetida) error(409, 'Ya hay una plantilla con ese nombre');

			const ids = items.map((item) => item.insumo_id);
			const existentes = await tx
				.select({ id: insumos.id })
				.from(insumos)
				.where(inArray(insumos.id, ids));
			if (existentes.length !== ids.length) error(400, 'Uno de los insumos ya no existe');

			const datos = { nombre, descripcion: descripcion || null };
			const [plantilla] = id
				? await tx
						.update(plantillas_insumos)
						.set(datos)
						.where(eq(plantillas_insumos.id, id))
						.returning({ id: plantillas_insumos.id })
				: await tx
						.insert(plantillas_insumos)
						.values(datos)
						.returning({ id: plantillas_insumos.id });
			if (!plantilla) error(404, 'La plantilla ya no existe');

			await tx
				.delete(plantilla_insumos_items)
				.where(eq(plantilla_insumos_items.plantilla_id, plantilla.id));
			await tx
				.insert(plantilla_insumos_items)
				.values(items.map((item, orden) => ({ ...item, plantilla_id: plantilla.id, orden })));
			return plantilla.id;
		});
		await getPlantillasInsumos().refresh();
		return plantillaId;
	}
);

export const eliminarPlantillaInsumos = command(v.number(), async (id) => {
	await requirePermission('cotizaciones', 'delete');
	await db.delete(plantillas_insumos).where(eq(plantillas_insumos.id, id));
	await getPlantillasInsumos().refresh();
});
