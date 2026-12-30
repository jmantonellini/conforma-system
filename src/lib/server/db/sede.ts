import { sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { Ejecutor } from '#lib/server/estados.ts';
import { ROLES } from '#lib/utils/permissions.ts';
import { empleados, usuarios } from './schema';

export const SIN_SEDE_ASIGNADA = 0;

export const enSedePropia = (sedeId: AnyColumn) =>
	sql`((select sede_actual()) is null or ${sedeId} = (select sede_actual()))`;

export async function limiteDeSede(ejecutor: Ejecutor) {
	const { rows } = await ejecutor.execute<{ sede: number | null }>(
		sql`select sede_actual() as sede`
	);
	return rows[0].sede;
}

export const haySedes = sql<boolean>`exists (
	select 1 from sedes s where s.empresa_id = ${usuarios.empresa_id} and s.activo
)`;

const veTodasLasSedes = sql`(
	not ${haySedes}
	or exists (select 1 from roles r where r.id = ${usuarios.rol_id} and r.nombre = ${ROLES.ADMIN})
	or exists (
		select 1 from roles_permisos rp
		join permisos p on p.id = rp.permiso_id
		where rp.rol_id = ${usuarios.rol_id} and p.modulo = 'sedes' and p.accion = 'view'
	)
)`;

export const limiteDelUsuario = sql<
	number | null
>`case when ${veTodasLasSedes} then null else coalesce(${empleados.sede_id}, ${SIN_SEDE_ASIGNADA}) end`;

export const usuarioVeSede = (sedeId: number | null): SQL =>
	sql`(${veTodasLasSedes} or ${empleados.sede_id} = ${sedeId})`;
