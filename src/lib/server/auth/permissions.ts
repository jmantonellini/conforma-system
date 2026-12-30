import { error } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { comoSistema } from '#lib/server/db/contexto.ts';
import { admiteEmpresa } from '#lib/server/inquilino.ts';
import {
	empleados,
	empresas,
	permisos,
	roles,
	roles_permisos,
	sesiones,
	suscripciones,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { and, eq, gt, or, sql } from 'drizzle-orm';
import { haySedes, limiteDelUsuario } from '#lib/server/db/sede.ts';
import { ROLES } from '#lib/utils/permissions.ts';
import {
	moduloHabilitado,
	permisoReal,
	reservadoATodasLasSedes
} from '#lib/modulos/configuracion/modulos.ts';
import {
	accesoSuscripcion,
	type EstadoSuscripcion,
	type Facturacion
} from '#lib/modulos/suscripcion/reglas.ts';

type UsuarioConRol = {
	rol?: { id?: number | null; nombre?: string | null } | null;
	modulos?: readonly string[] | null;
	limite_sede?: number | null;
};

const sesionesPorRequest = new WeakMap<
	object,
	{ sessionId: string; usuario: Promise<Awaited<ReturnType<typeof buscarUsuarioDeSesion>> | null> }
>();

export function usuarioDeSesion() {
	const event = getRequestEvent();
	const sessionId = event.cookies.get('session');
	if (!sessionId) return Promise.resolve(null);
	const cache = sesionesPorRequest.get(event);
	if (cache?.sessionId === sessionId) return cache.usuario;
	const inquilino = event.locals.inquilino ?? { tipo: 'libre' as const };
	const usuario = comoSistema(() => buscarUsuarioDeSesion(sessionId)).then((encontrado) =>
		encontrado && admiteEmpresa(inquilino, encontrado.empresa_id) ? encontrado : null
	);
	sesionesPorRequest.set(event, { sessionId, usuario });
	return usuario;
}

async function buscarUsuarioDeSesion(sessionId: string) {
	const [user] = await db
		.select({
			id: usuarios.id,
			username: usuarios.username,
			empresa_id: usuarios.empresa_id,
			empresa: empresas.razon_social,
			es_plataforma: usuarios.es_plataforma,
			modulos: empresas.modulos,
			facturacion: empresas.facturacion,
			suscripcion: {
				estado: suscripciones.estado,
				prueba_hasta: suscripciones.prueba_hasta,
				pagado_hasta: suscripciones.pagado_hasta
			},
			empleado_id: usuarios.empleado_id,
			empleado: { nombre: empleados.nombre, apellido: empleados.apellido },
			con_sedes: haySedes,
			limite_sede: limiteDelUsuario,
			rol: { id: roles.id, nombre: roles.nombre, descripcion: roles.descripcion }
		})
		.from(sesiones)
		.innerJoin(usuarios, eq(usuarios.id, sesiones.user_id))
		.innerJoin(empresas, eq(empresas.id, usuarios.empresa_id))
		.leftJoin(suscripciones, eq(suscripciones.empresa_id, usuarios.empresa_id))
		.leftJoin(roles, eq(roles.id, usuarios.rol_id))
		.leftJoin(empleados, eq(empleados.id, usuarios.empleado_id))
		.where(
			and(
				eq(sesiones.id, sessionId),
				gt(sesiones.expires_at, new Date()),
				sql`${usuarios.activo} is not false`
			)
		)
		.limit(1);

	if (!user) return null;
	return {
		...user,
		modulos: user.modulos.filter(
			(modulo) => modulo === 'finanzas' || !reservadoATodasLasSedes(user, modulo)
		)
	};
}

export function accesoDe(user: {
	facturacion: Facturacion;
	suscripcion: {
		estado: EstadoSuscripcion;
		prueba_hasta: Date | null;
		pagado_hasta: Date | null;
	} | null;
}) {
	return accesoSuscripcion({
		facturacion: user.facturacion,
		estado: user.suscripcion?.estado ?? null,
		prueba_hasta: user.suscripcion?.prueba_hasta ?? null,
		pagado_hasta: user.suscripcion?.pagado_hasta ?? null
	});
}

export type UsuarioSesion = NonNullable<Awaited<ReturnType<typeof usuarioDeSesion>>>;

export async function tienePermiso(user: UsuarioConRol, modulo: string, accion = 'view') {
	if (reservadoATodasLasSedes(user, modulo)) return false;
	const real = permisoReal(modulo);
	if (!moduloHabilitado(user.modulos, real)) return false;
	if (user.rol?.nombre === ROLES.ADMIN) return true;
	if (!user.rol?.id) return false;

	const [permiso] = await db
		.select({ id: permisos.id })
		.from(roles_permisos)
		.innerJoin(permisos, eq(roles_permisos.permiso_id, permisos.id))
		.where(
			and(
				eq(roles_permisos.rol_id, user.rol.id),
				eq(permisos.modulo, real),
				eq(permisos.accion, accion)
			)
		)
		.limit(1);

	return Boolean(permiso);
}

export const puedeVerImportes = (user: UsuarioConRol, modulo: string) =>
	tienePermiso(user, modulo, 'importes');

export async function veImportesSesion(modulo: string) {
	const user = await usuarioDeSesion();
	return user ? puedeVerImportes(user, modulo) : false;
}

export async function puedeVerAlgunImporte(user: UsuarioConRol) {
	if (user.rol?.nombre === ROLES.ADMIN) return true;
	if (!user.rol?.id) return false;
	const concedidos = await db
		.select({ modulo: permisos.modulo })
		.from(roles_permisos)
		.innerJoin(permisos, eq(roles_permisos.permiso_id, permisos.id))
		.where(
			and(
				eq(roles_permisos.rol_id, user.rol.id),
				or(eq(permisos.accion, 'importes'), eq(permisos.modulo, 'finanzas'))
			)
		);
	return concedidos.some(({ modulo }) => moduloHabilitado(user.modulos, modulo));
}

export async function requireUsuario(mensaje = 'Sesión vencida') {
	const user = await usuarioDeSesion();
	if (!user) error(401, mensaje);
	return user;
}

export async function requireAlguno(
	opciones: [modulo: string, accion: string][],
	mensaje = 'No tenés permiso para realizar esta acción'
) {
	const user = await requireUsuario('No autorizado');
	for (const [modulo, accion] of opciones) {
		if (await tienePermiso(user, modulo, accion)) return user;
	}
	error(403, mensaje);
}

export async function requireImportes(modulo: string) {
	const user = await requireUsuario('No autorizado');
	if (!(await puedeVerImportes(user, modulo))) {
		error(403, 'No tenés permiso para ver importes');
	}
	return user;
}

export async function requirePlataforma() {
	const user = await requireUsuario('No autorizado');
	if (!user.es_plataforma) error(404, 'No encontrado');
	return user;
}

export async function requirePermission(modulo: string, accion = 'view') {
	const user = await requireUsuario('No autorizado');
	if (!(await tienePermiso(user, modulo, accion))) {
		error(403, 'No tenés permiso para realizar esta acción');
	}
	return user;
}

export function ocultar<T extends object, K extends keyof T>(objeto: T, campos: readonly K[]) {
	const copia = { ...objeto } as Omit<T, K> & { [P in K]: T[P] | null };
	for (const campo of campos) (copia as Record<K, null>)[campo] = null;
	return copia;
}
