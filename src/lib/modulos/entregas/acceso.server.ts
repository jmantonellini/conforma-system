import { and, eq, exists, sql, type AnyColumn } from 'drizzle-orm';
import { requirePermission, tienePermiso } from '#lib/server/auth/permissions.ts';
import { db } from '#lib/server/db/index.ts';
import { lugar_responsables } from '#lib/server/db/schema/index.ts';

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
