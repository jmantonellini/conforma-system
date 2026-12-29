import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { getCurrentUser } from '#lib/modulos/configuracion/usuarios.remote.ts';
import { getPermisosByRol } from '#lib/modulos/configuracion/roles.remote.ts';
import { Paths } from '#lib/tipos.ts';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { accesoDe } from '#lib/server/auth/permissions.ts';

export const load = (async ({ cookies, url }) => {
	const session = cookies.get('session');

	if (!session) {
		throw redirect(303, Paths.LOGIN);
	}

	const user = await getCurrentUser();
	if (!user) throw redirect(303, Paths.LOGIN);

	const acceso = accesoDe(user);
	if (acceso.tipo === 'bloqueada' && url.pathname !== Paths.SUSCRIPCION) {
		throw redirect(303, Paths.SUSCRIPCION);
	}

	const [permisos, empresa] = await Promise.all([
		user.rol?.id ? getPermisosByRol(user.rol.id) : [],
		obtenerEmpresa()
	]);

	return {
		user,
		permisos,
		acceso,
		empresa: empresa
			? { razon_social: empresa.razon_social, logo: empresa.logo_key, color: empresa.color_marca }
			: null
	};
}) satisfies LayoutServerLoad;
