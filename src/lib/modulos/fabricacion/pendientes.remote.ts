import { query } from '$app/server';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { trabajosPendientes } from './pendientes.server';

export const getTrabajosPendientes = query(async () => {
	await requirePermission('fabricacion', 'view');
	return trabajosPendientes();
});
