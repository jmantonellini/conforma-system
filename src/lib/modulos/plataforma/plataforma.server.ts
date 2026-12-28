import { error } from '@sveltejs/kit';
import bcrypt from 'bcryptjs';
import { and, asc, count, ne, eq, getTableColumns, max, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { comoSistema } from '#lib/server/db/contexto.ts';
import { olvidarSubdominios } from '#lib/server/inquilino.ts';
import {
	empleados,
	empresas,
	estados,
	permisos,
	regimenes_retencion,
	roles,
	roles_permisos,
	suscripciones,
	tipos_insumo,
	transiciones_estado,
	ubicaciones_stock,
	unidades_medida,
	usuarios
} from '#lib/server/db/schema/index.ts';
import {
	esContratable,
	modulosActivos,
	MODULOS_CONTRATABLES
} from '#lib/modulos/configuracion/modulos.ts';
import { cambiarPrecio } from '#lib/modulos/suscripcion/suscripcion.server.ts';
import { DIAS_PRUEBA, sumarDias } from '#lib/modulos/suscripcion/reglas.ts';
import {
	ESTADOS_INICIALES,
	ROLES_INICIALES,
	TIPOS_INSUMO_INICIALES,
	TRANSICIONES_INICIALES,
	UNIDADES_INICIALES
} from './plantilla';
import type { NuevaEmpresa } from './plataforma.schema';

const finDelDia = (fecha: string) => new Date(`${fecha}T23:59:59-03:00`);

export function validarModulos(elegidos: readonly string[]) {
	const desconocido = elegidos.find((modulo) => !esContratable(modulo));
	if (desconocido) error(400, `Módulo desconocido: ${desconocido}`);
	const activos = modulosActivos(elegidos);
	for (const { modulo, requiere } of MODULOS_CONTRATABLES) {
		if (!elegidos.includes(modulo) || activos.has(modulo)) continue;
		error(400, `${modulo} necesita ${requiere.filter((r) => !elegidos.includes(r)).join(' y ')}`);
	}
	return MODULOS_CONTRATABLES.map(({ modulo }) => modulo).filter((m) => elegidos.includes(m));
}

export const listarEmpresas = () =>
	comoSistema(() =>
		db
			.select({
				...getTableColumns(empresas),
				suscripcion: {
					estado: suscripciones.estado,
					precio_mensual: suscripciones.precio_mensual,
					prueba_hasta: suscripciones.prueba_hasta,
					pagado_hasta: suscripciones.pagado_hasta,
					mp_estado: suscripciones.mp_estado
				},
				usuarios: count(usuarios.id),
				ultimo_acceso: max(usuarios.ultimo_acceso)
			})
			.from(empresas)
			.leftJoin(usuarios, eq(usuarios.empresa_id, empresas.id))
			.leftJoin(suscripciones, eq(suscripciones.empresa_id, empresas.id))
			.groupBy(empresas.id, suscripciones.id)
			.orderBy(asc(empresas.id))
	);

export function crearEmpresa(datos: NuevaEmpresa) {
	const modulos = validarModulos(datos.modulos);
	return comoSistema(() =>
		db.transaction(async (tx) => {
			const [ocupado] = await tx
				.select({ id: usuarios.id })
				.from(usuarios)
				.where(sql`lower(${usuarios.username}) = ${datos.username}`);
			if (ocupado) error(400, 'Ese nombre de usuario ya existe');
			await asegurarSubdominioLibre(tx, datos.subdominio);
			if (datos.cuit) {
				const [repetida] = await tx
					.select({ id: empresas.id })
					.from(empresas)
					.where(eq(empresas.cuit, datos.cuit));
				if (repetida) error(400, 'Ya hay una empresa con ese CUIT');
			}

			const [empresa] = await tx
				.insert(empresas)
				.values({
					razon_social: datos.razon_social,
					subdominio: datos.subdominio,
					cuit: datos.cuit || null,
					email: datos.email || null,
					modulos
				})
				.returning({ id: empresas.id });
			const empresa_id = empresa.id;
			await tx.execute(sql`SELECT set_config('app.empresa_id', ${String(empresa_id)}, true)`);

			const catalogo = await tx
				.select({ id: permisos.id, modulo: permisos.modulo, accion: permisos.accion })
				.from(permisos);
			const rolesCreados = await tx
				.insert(roles)
				.values(
					ROLES_INICIALES.map(({ nombre, descripcion }) => ({ empresa_id, nombre, descripcion }))
				)
				.returning({ id: roles.id, nombre: roles.nombre });
			const concesiones = ROLES_INICIALES.flatMap(({ nombre, permisos: lista }) => {
				const rol = rolesCreados.find((r) => r.nombre === nombre)!;
				return lista.flatMap(([modulo, acciones]) =>
					catalogo
						.filter((p) => p.modulo === modulo && acciones.includes(p.accion))
						.map((p) => ({ rol_id: rol.id, permiso_id: p.id }))
				);
			});
			if (concesiones.length) await tx.insert(roles_permisos).values(concesiones);

			const estadosCreados = await tx
				.insert(estados)
				.values(ESTADOS_INICIALES.map((estado) => ({ ...estado, empresa_id })))
				.returning({ id: estados.id, flujo: estados.flujo, slug: estados.slug });
			const idEstado = (flujo: string, slug: string) =>
				estadosCreados.find((e) => e.flujo === flujo && e.slug === slug)!.id;
			await tx.insert(transiciones_estado).values(
				Object.entries(TRANSICIONES_INICIALES).flatMap(([flujo, pares]) =>
					pares.map(([origen, destino]) => ({
						empresa_id,
						estado_origen_id: idEstado(flujo, origen),
						estado_destino_id: idEstado(flujo, destino)
					}))
				)
			);

			await tx.insert(suscripciones).values({
				empresa_id,
				estado: 'prueba',
				precio_mensual: datos.precio_mensual,
				prueba_hasta: sumarDias(new Date(), DIAS_PRUEBA)
			});

			await tx
				.insert(ubicaciones_stock)
				.values({ empresa_id, tipo: 'deposito', nombre: 'Depósito central' });

			await tx
				.insert(tipos_insumo)
				.values(TIPOS_INSUMO_INICIALES.map((tipo) => ({ ...tipo, empresa_id })));
			await tx
				.insert(unidades_medida)
				.values(UNIDADES_INICIALES.map((unidad) => ({ ...unidad, empresa_id })));

			const referencia = await tx
				.select()
				.from(regimenes_retencion)
				.where(
					eq(
						regimenes_retencion.empresa_id,
						sql`(SELECT min(${empresas.id}) FROM ${empresas} WHERE ${empresas.id} <> ${empresa_id})`
					)
				);
			if (referencia.length) {
				await tx.insert(regimenes_retencion).values(
					referencia.map(({ id: _id, created_at: _c, updated_at: _u, ...regimen }) => ({
						...regimen,
						empresa_id
					}))
				);
			}

			const [empleado] = await tx
				.insert(empleados)
				.values({ empresa_id, nombre: datos.nombre, apellido: datos.apellido })
				.returning({ id: empleados.id });
			const admin = rolesCreados.find((r) => r.nombre === 'admin')!;
			await tx.insert(usuarios).values({
				empresa_id,
				username: datos.username,
				password_hash: bcrypt.hashSync(datos.password, 10),
				rol_id: admin.id,
				empleado_id: empleado.id
			});

			return empresa_id;
		})
	);
}

async function asegurarSubdominioLibre(
	ejecutor: Pick<typeof db, 'select'>,
	subdominio: string,
	empresaId?: number
) {
	const [ocupada] = await ejecutor
		.select({ id: empresas.id })
		.from(empresas)
		.where(
			and(eq(empresas.subdominio, subdominio), empresaId ? ne(empresas.id, empresaId) : undefined)
		);
	if (ocupada) error(400, 'Ese subdominio ya lo usa otra empresa');
}

export async function actualizarEmpresa(
	empresaId: number,
	datos: {
		subdominio: string;
		modulos: readonly string[];
		facturacion: 'suscripcion' | 'exenta';
		precio_mensual: number;
		prueba_hasta: string | null;
	}
) {
	const modulos = validarModulos(datos.modulos);
	const [empresa] = await comoSistema(async () => {
		await asegurarSubdominioLibre(db, datos.subdominio, empresaId);
		return db
			.update(empresas)
			.set({
				subdominio: datos.subdominio,
				modulos,
				facturacion: datos.facturacion,
				updated_at: new Date()
			})
			.where(eq(empresas.id, empresaId))
			.returning({ id: empresas.id });
	});
	if (!empresa) error(404, 'Empresa no encontrada');
	await cambiarPrecio(empresaId, datos.precio_mensual);
	await comoSistema(() =>
		db
			.insert(suscripciones)
			.values({
				empresa_id: empresaId,
				precio_mensual: datos.precio_mensual,
				prueba_hasta: datos.prueba_hasta ? finDelDia(datos.prueba_hasta) : null
			})
			.onConflictDoUpdate({
				target: suscripciones.empresa_id,
				set: {
					prueba_hasta: datos.prueba_hasta ? finDelDia(datos.prueba_hasta) : null,
					updated_at: new Date()
				}
			})
	);
	olvidarSubdominios();
}
