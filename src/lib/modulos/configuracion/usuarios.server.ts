import { error } from '@sveltejs/kit';
import bcrypt from 'bcryptjs';
import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { db, secuencial, type Tx } from '#lib/server/db/index.ts';
import { comoSistema } from '#lib/server/db/contexto.ts';
import { limiteDelUsuario } from '#lib/server/db/sede.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import { empleados, roles, sesiones, usuarios, sedes } from '#lib/server/db/schema/index.ts';

type DatosUsuario = {
	username: string;
	password_hash?: string;
	empleado_id?: number;
	rol_id?: number;
};

const cifrar = (clave: string) => bcrypt.hashSync(clave, 10);

export function listarUsuariosTx(tx: Ejecutor) {
	return tx
		.select({
			id: usuarios.id,
			username: usuarios.username,
			activo: usuarios.activo,
			ultimo_acceso: usuarios.ultimo_acceso,
			rol: { id: roles.id, nombre: roles.nombre },
			empleado: { id: empleados.id, nombre: empleados.nombre, apellido: empleados.apellido },
			sede: sedes.nombre,
			limite_sede: limiteDelUsuario
		})
		.from(usuarios)
		.leftJoin(roles, eq(roles.id, usuarios.rol_id))
		.leftJoin(empleados, eq(empleados.id, usuarios.empleado_id))
		.leftJoin(sedes, eq(sedes.id, empleados.sede_id))
		.orderBy(asc(usuarios.username));
}

export function listarUsuariosSinEmpleadoTx(tx: Ejecutor) {
	return tx
		.select({ id: usuarios.id, username: usuarios.username })
		.from(usuarios)
		.where(isNull(usuarios.empleado_id))
		.orderBy(asc(usuarios.username));
}

async function exigirEmpleadoLibreTx(tx: Ejecutor, empleadoId: number | null, usuarioId?: number) {
	if (!empleadoId) return;
	const [ocupado] = await tx
		.select({ username: usuarios.username })
		.from(usuarios)
		.where(
			and(eq(usuarios.empleado_id, empleadoId), usuarioId ? ne(usuarios.id, usuarioId) : undefined)
		);
	if (ocupado) error(400, `Ese empleado ya está vinculado al usuario ${ocupado.username}`);
}

async function exigirUsernameLibre(username: string, usuarioId?: number) {
	const [existente] = await comoSistema(() =>
		db
			.select({ id: usuarios.id })
			.from(usuarios)
			.where(
				and(
					sql`lower(${usuarios.username}) = ${username}`,
					usuarioId ? ne(usuarios.id, usuarioId) : undefined
				)
			)
	);
	if (existente) error(400, 'Ese nombre de usuario ya existe');
}

async function validarUsuarioTx(tx: Ejecutor, data: DatosUsuario, usuarioId?: number) {
	const referencias = { rol_id: data.rol_id || null, empleado_id: data.empleado_id || null };
	await exigirReferenciasUsuarioTx(tx, referencias);
	await secuencial(
		() => exigirUsernameLibre(data.username, usuarioId),
		() => exigirEmpleadoLibreTx(tx, referencias.empleado_id, usuarioId)
	);
	return { username: data.username, ...referencias };
}

export async function crearUsuarioTx(tx: Ejecutor, data: DatosUsuario & { password_hash: string }) {
	const valores = await validarUsuarioTx(tx, data);
	await tx.insert(usuarios).values({ ...valores, password_hash: cifrar(data.password_hash) });
}

export async function prepararCambiosUsuarioTx(
	tx: Ejecutor,
	actor: { es_plataforma: boolean },
	id: number,
	data: DatosUsuario
) {
	await exigirUsuarioModificableTx(tx, actor, id);
	const valores = await validarUsuarioTx(tx, data, id);
	return {
		...valores,
		...(data.password_hash && { password_hash: cifrar(data.password_hash) })
	};
}

export async function eliminarUsuarioTx(
	tx: Ejecutor,
	actor: { id: number; es_plataforma: boolean },
	id: number
) {
	if (actor.id === id) error(400, 'No podés eliminar tu propio usuario');
	await exigirUsuarioModificableTx(tx, actor, id);
	await tx.delete(usuarios).where(eq(usuarios.id, id));
}

export async function vincularUsuarioEmpleadoTx(
	tx: Tx,
	actor: { es_plataforma: boolean },
	empleadoId: number,
	usuarioId: number | null
) {
	await exigirReferenciasUsuarioTx(tx, { empleado_id: empleadoId });
	const afectados = or(
		eq(usuarios.empleado_id, empleadoId),
		usuarioId ? eq(usuarios.id, usuarioId) : undefined
	);
	const filas = await tx
		.select({ id: usuarios.id, es_plataforma: usuarios.es_plataforma })
		.from(usuarios)
		.where(afectados);
	if (usuarioId && !filas.some((u) => u.id === usuarioId)) error(404, 'Usuario no encontrado');
	if (!actor.es_plataforma && filas.some((u) => u.es_plataforma)) {
		error(403, 'Solo un usuario de plataforma puede modificar este usuario');
	}
	await tx.update(usuarios).set({ empleado_id: null }).where(afectados);
	if (usuarioId) {
		await tx.update(usuarios).set({ empleado_id: empleadoId }).where(eq(usuarios.id, usuarioId));
	}
}

export async function exigirReferenciasUsuarioTx(
	tx: Pick<Tx, 'select'>,
	{ rol_id, empleado_id }: { rol_id?: number | null; empleado_id?: number | null }
) {
	await exigirExistentes(tx, roles, rol_id, 'Rol no encontrado');
	await exigirExistentes(tx, empleados, empleado_id, 'Empleado no encontrado');
}

export async function exigirUsuarioModificableTx(
	tx: Pick<Tx, 'select'>,
	actor: { es_plataforma: boolean },
	usuarioId: number
) {
	const [usuario] = await tx
		.select({ es_plataforma: usuarios.es_plataforma })
		.from(usuarios)
		.where(eq(usuarios.id, usuarioId));
	if (!usuario) error(404, 'Usuario no encontrado');
	if (usuario.es_plataforma && !actor.es_plataforma) {
		error(403, 'Solo un usuario de plataforma puede modificar este usuario');
	}
}

export async function actualizarUsuarioTx(
	tx: Pick<Tx, 'update' | 'delete'>,
	actorId: number,
	usuarioId: number,
	valores: Partial<typeof usuarios.$inferInsert>
) {
	await tx.update(usuarios).set(valores).where(eq(usuarios.id, usuarioId));
	if (valores.password_hash && usuarioId !== actorId) {
		await tx.delete(sesiones).where(eq(sesiones.user_id, usuarioId));
	}
}
