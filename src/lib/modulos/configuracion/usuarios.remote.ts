import * as v from 'valibot';
import { command, form, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission, usuarioDeSesion } from '#lib/server/auth/permissions.ts';
import { getEmpleadosSinUsuario } from '#lib/modulos/personal/empleados.remote.ts';
import { getFichaEmpleado } from '#lib/modulos/personal/personal.remote.ts';
import { ActualizarUsuarioSchema, CrearUsuarioSchema } from './usuarios.schema';
import {
	actualizarUsuarioTx,
	crearUsuarioTx,
	eliminarUsuarioTx,
	listarUsuariosSinEmpleadoTx,
	listarUsuariosTx,
	prepararCambiosUsuarioTx,
	vincularUsuarioEmpleadoTx
} from './usuarios.server';

export const getCurrentUser = query(usuarioDeSesion);

export const getUsuarios = query(async () => {
	await requirePermission('configuracion', 'view');
	return listarUsuariosTx(db);
});

export type UsuarioListado = Awaited<ReturnType<typeof getUsuarios>>[number];

function refrescar() {
	getUsuarios().refresh();
	getEmpleadosSinUsuario().refresh();
	getUsuariosSinEmpleado().refresh();
}

export const crearUsuario = form(CrearUsuarioSchema, async (data) => {
	await requirePermission('configuracion', 'edit');
	await crearUsuarioTx(db, data);
	refrescar();
});

export const actualizarUsuario = form(ActualizarUsuarioSchema, async ({ id, ...data }) => {
	const actual = await requirePermission('configuracion', 'edit');
	const cambios = await prepararCambiosUsuarioTx(db, actual, id, data);
	await db.transaction((tx) => actualizarUsuarioTx(tx, actual.id, id, cambios));
	refrescar();
});

export const deleteUsuario = command(v.number(), async (id) => {
	const actual = await requirePermission('configuracion', 'edit');
	await eliminarUsuarioTx(db, actual, id);
	refrescar();
});

export const getUsuariosSinEmpleado = query(async () => {
	await requirePermission('configuracion', 'view');
	return listarUsuariosSinEmpleadoTx(db);
});

export const vincularUsuarioEmpleado = command(
	v.object({ empleado_id: v.number(), usuario_id: v.nullable(v.number()) }),
	async ({ empleado_id, usuario_id }) => {
		const actual = await requirePermission('configuracion', 'edit');
		await db.transaction((tx) => vincularUsuarioEmpleadoTx(tx, actual, empleado_id, usuario_id));
		refrescar();
		getFichaEmpleado(empleado_id).refresh();
	}
);
