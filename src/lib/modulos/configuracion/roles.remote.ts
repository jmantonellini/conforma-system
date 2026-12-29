import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission, requireUsuario } from '#lib/server/auth/permissions.ts';
import {
	actualizarRolTx,
	crearRolTx,
	eliminarRolTx,
	guardarPermisosRolTx,
	listarRolesTx,
	permisosDeRolTx
} from './roles.server';

const DatosRolSchema = v.object({
	nombre: v.pipe(v.string(), v.trim(), v.nonEmpty('Poné un nombre'), v.maxLength(60)),
	descripcion: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200)))
});

export const getRoles = query(async () => {
	await requirePermission('configuracion', 'view');
	return listarRolesTx(db);
});

export type RolListado = Awaited<ReturnType<typeof getRoles>>[number];

export const getPermisosByRol = query(v.number(), async (rolId) => {
	const usuario = await requireUsuario();
	if (usuario.rol?.id !== rolId) await requirePermission('configuracion', 'view');
	return permisosDeRolTx(db, rolId);
});

export const guardarPermisosRol = command(
	v.object({
		rol_id: v.number(),
		permisos: v.array(v.object({ modulo: v.string(), accion: v.string() }))
	}),
	async ({ rol_id, permisos }) => {
		await requirePermission('configuracion', 'edit');
		await db.transaction((tx) => guardarPermisosRolTx(tx, rol_id, permisos));
		getPermisosByRol(rol_id).refresh();
		getRoles().refresh();
	}
);

export const crearRol = command(DatosRolSchema, async (datos) => {
	await requirePermission('configuracion', 'edit');
	const rol = await crearRolTx(db, datos);
	getRoles().refresh();
	return rol;
});

export const actualizarRol = command(
	v.object({ id: v.number(), ...DatosRolSchema.entries }),
	async ({ id, ...datos }) => {
		await requirePermission('configuracion', 'edit');
		await actualizarRolTx(db, id, datos);
		getRoles().refresh();
	}
);

export const eliminarRol = command(v.number(), async (id) => {
	await requirePermission('configuracion', 'edit');
	await eliminarRolTx(db, id);
	getRoles().refresh();
});
