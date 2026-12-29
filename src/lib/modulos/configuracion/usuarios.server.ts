import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import { empleados, roles, sesiones, usuarios } from '#lib/server/db/schema/index.ts';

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
