import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { SedeSchema } from './sedes.schema';
import { eliminarSedeTx, guardarSedeTx, listarSedes } from './sedes.server';

export const getSedes = query(async () => {
	await requirePermission('configuracion', 'view');
	return listarSedes(db);
});

export const guardarSede = command(SedeSchema, async (datos) => {
	await requirePermission('configuracion', 'edit');
	await db.transaction((tx) => guardarSedeTx(tx, datos));
	getSedes().refresh();
});

export const eliminarSede = command(v.number(), async (id) => {
	await requirePermission('configuracion', 'edit');
	await db.transaction((tx) => eliminarSedeTx(tx, id));
	getSedes().refresh();
});
