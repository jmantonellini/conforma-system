import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { PlantillaInsumosSchema } from './plantillas.schema';
import { eliminarPlantilla, guardarPlantilla, listarPlantillas } from './plantillas.server';

export const getPlantillasInsumos = query(async () => {
	const user = await requirePermission('cotizaciones', 'view');
	return listarPlantillas(db, await puedeVerImportes(user, 'cotizaciones'));
});

export const guardarPlantillaInsumos = command(PlantillaInsumosSchema, async (datos) => {
	await requirePermission('cotizaciones', datos.id ? 'edit' : 'create');
	const plantillaId = await db.transaction((tx) => guardarPlantilla(tx, datos));
	await getPlantillasInsumos().refresh();
	return plantillaId;
});

export const eliminarPlantillaInsumos = command(v.number(), async (id) => {
	await requirePermission('cotizaciones', 'delete');
	await eliminarPlantilla(db, id);
	await getPlantillasInsumos().refresh();
});
