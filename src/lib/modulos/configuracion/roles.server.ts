import { error } from '@sveltejs/kit';
import { and, asc, count, eq, ne } from 'drizzle-orm';
import { secuencial, type Tx } from '#lib/server/db/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { permisos, roles, roles_permisos, usuarios } from '#lib/server/db/schema/index.ts';
import { PERMISOS_ESTANDAR, ROL_ADMINISTRADOR } from './permisos';

type DatosRol = { nombre: string; descripcion?: string };
type Permiso = { modulo: string; accion: string };

const clave = (modulo: string, accion: string) => `${modulo}.${accion}`;
const ESTANDAR = new Set(PERMISOS_ESTANDAR.map((p) => clave(p.modulo, p.accion)));

export async function listarRolesTx(tx: Ejecutor) {
	const [lista, usos] = await secuencial(
		() => tx.select().from(roles).orderBy(asc(roles.nombre)),
		() =>
			tx
				.select({ rol_id: usuarios.rol_id, usuarios: count() })
				.from(usuarios)
				.groupBy(usuarios.rol_id)
	);
	const porRol = new Map(usos.map((u) => [u.rol_id, u.usuarios]));
	return lista.map((rol) => ({
		...rol,
		usuarios: porRol.get(rol.id) ?? 0,
		esAdministrador: rol.nombre === ROL_ADMINISTRADOR
	}));
}

export function permisosDeRolTx(tx: Ejecutor, rolId: number) {
	return tx
		.select({ id: permisos.id, modulo: permisos.modulo, accion: permisos.accion })
		.from(roles_permisos)
		.innerJoin(permisos, eq(roles_permisos.permiso_id, permisos.id))
		.innerJoin(roles, eq(roles.id, roles_permisos.rol_id))
		.where(eq(roles_permisos.rol_id, rolId));
}

async function exigirRolEditableTx(tx: Ejecutor, rolId: number) {
	const [rol] = await tx.select().from(roles).where(eq(roles.id, rolId));
	if (!rol) error(404, 'Rol no encontrado');
	if (rol.nombre === ROL_ADMINISTRADOR) error(400, 'El rol admin siempre tiene acceso total');
}

async function exigirNombreLibreTx(tx: Ejecutor, nombre: string, excepto?: number) {
	const [existente] = await tx
		.select({ id: roles.id })
		.from(roles)
		.where(and(eq(roles.nombre, nombre), excepto ? ne(roles.id, excepto) : undefined));
	if (existente) error(400, 'Ya existe un rol con ese nombre');
}

export async function guardarPermisosRolTx(tx: Tx, rolId: number, elegidos: Permiso[]) {
	await exigirRolEditableTx(tx, rolId);

	const claves = new Set(elegidos.map((p) => clave(p.modulo, p.accion)));
	for (const p of elegidos) claves.add(clave(p.modulo, 'view'));
	const validas = [...claves].filter((c) => ESTANDAR.has(c));

	const catalogo = await tx.select().from(permisos);
	const ids = catalogo.filter((p) => validas.includes(clave(p.modulo, p.accion))).map((p) => p.id);

	await tx.delete(roles_permisos).where(eq(roles_permisos.rol_id, rolId));
	if (ids.length) {
		await tx
			.insert(roles_permisos)
			.values(ids.map((permiso_id) => ({ rol_id: rolId, permiso_id })));
	}
}

export async function crearRolTx(tx: Ejecutor, { nombre, descripcion }: DatosRol) {
	await exigirNombreLibreTx(tx, nombre);
	const [rol] = await tx
		.insert(roles)
		.values({ nombre, descripcion: descripcion || null })
		.returning({ id: roles.id });
	return rol;
}

export async function actualizarRolTx(tx: Ejecutor, id: number, { nombre, descripcion }: DatosRol) {
	await exigirRolEditableTx(tx, id);
	await exigirNombreLibreTx(tx, nombre, id);
	await tx
		.update(roles)
		.set({ nombre, descripcion: descripcion || null })
		.where(eq(roles.id, id));
}

export async function eliminarRolTx(tx: Ejecutor, id: number) {
	await exigirRolEditableTx(tx, id);
	const [{ total }] = await tx
		.select({ total: count() })
		.from(usuarios)
		.where(eq(usuarios.rol_id, id));
	if (total) error(400, 'Reasigná los usuarios de este rol antes de eliminarlo');
	await tx.delete(roles).where(eq(roles.id, id));
}
