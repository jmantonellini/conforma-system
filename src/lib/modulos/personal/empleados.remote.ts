import { query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { empleados, usuarios } from '#lib/server/db/schema/index.ts';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { enSedePropia } from '#lib/server/db/sede.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';

export const getEmpleadosOpciones = query(async () => {
	return db
		.select({ id: empleados.id, nombre: empleados.nombre, apellido: empleados.apellido })
		.from(empleados)
		.where(and(eq(empleados.activo, true), enSedePropia(empleados.sede_id)))
		.orderBy(asc(empleados.nombre));
});

export const getEmpleadosSinUsuario = query(async () => {
	await requirePermission('configuracion', 'view');
	return await db
		.select({
			id: empleados.id,
			nombre: empleados.nombre,
			apellido: empleados.apellido
		})
		.from(empleados)
		.leftJoin(usuarios, eq(empleados.id, usuarios.empleado_id))
		.where(isNull(usuarios.empleado_id));
});
