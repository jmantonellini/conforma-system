import {
	moduloHabilitado,
	permisoReal,
	reservadoATodasLasSedes
} from '#lib/modulos/configuracion/modulos.ts';

type Permiso = { modulo: string | null; accion: string | null };
type Usuario = {
	rol?: { nombre?: string } | null;
	modulos?: readonly string[] | null;
	limite_sede?: number | null;
} | null;

export const ROLES = {
	ADMIN: 'admin'
} as const;

export function esRol(user: Usuario, rol: string) {
	return user?.rol?.nombre === rol;
}

export function can(
	user: Usuario,
	permisos: Permiso[],
	modulo: string,
	accion: string = 'view'
): boolean {
	const real = permisoReal(modulo);
	if (!user || !moduloHabilitado(user.modulos, real)) return false;
	if (reservadoATodasLasSedes(user, modulo)) return false;
	if (esRol(user, ROLES.ADMIN)) return true;
	return permisos.some((p) => p.modulo === real && p.accion === accion);
}

export function tieneImportes(user: Usuario, permisos: Permiso[], modulo: string) {
	return can(user, permisos, modulo, 'importes');
}

export function veAlgunImporte(user: Usuario, permisos: Permiso[]) {
	if (!user) return false;
	if (esRol(user, ROLES.ADMIN)) return true;
	return permisos.some(
		(p) =>
			(p.accion === 'importes' || p.modulo === 'finanzas') &&
			moduloHabilitado(user.modulos, p.modulo ?? '')
	);
}
