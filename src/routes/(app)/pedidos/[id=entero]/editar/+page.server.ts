import { requireImportes } from '#lib/server/auth/permissions.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	await requireImportes('pedidos');
};
