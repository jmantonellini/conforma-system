import { error } from '@sveltejs/kit';
import { and, eq, exists, sql, type AnyColumn } from 'drizzle-orm';
import { requireAlguno, requirePermission, tienePermiso } from '#lib/server/auth/permissions.ts';
import { db } from '#lib/server/db/index.ts';
import { lugar_responsables, ordenes_entrega } from '#lib/server/db/schema/index.ts';

export type AccesoEntregas = { usuarioId: number; todos: boolean };

export async function requireEntregas(accion: 'view' | 'create' | 'edit' | 'delete' | 'preparar') {
	const user = await requirePermission('entregas', accion);
	const todos =
		(await tienePermiso(user, 'entregas', 'todos')) ||
		(await tienePermiso(user, 'entregas', 'preparar'));
	return { user, acceso: { usuarioId: user.id, todos } satisfies AccesoEntregas };
}

export const lugarAccesible = (lugarId: AnyColumn, { usuarioId, todos }: AccesoEntregas) =>
	todos
		? undefined
		: exists(
				db
					.select({ uno: sql`1` })
					.from(lugar_responsables)
					.where(
						and(
							eq(lugar_responsables.lugar_id, lugarId),
							eq(lugar_responsables.usuario_id, usuarioId)
						)
					)
			);

export async function requireEntregar() {
	const user = await requireAlguno([
		['entregas', 'edit'],
		['entregas', 'preparar']
	]);
	const { acceso } = await requireEntregas('view');
	return { user, acceso };
}

export async function exigirVerEntrega(id: number) {
	const { acceso } = await requireEntregas('view');
	const [orden] = await db
		.select({ id: ordenes_entrega.id })
		.from(ordenes_entrega)
		.where(and(eq(ordenes_entrega.id, id), lugarAccesible(ordenes_entrega.lugar_id, acceso)));
	if (!orden) error(404, 'Archivo no encontrado');
}
