import * as v from 'valibot';
import { query, form, command } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { empleados, usuarios } from '#lib/server/db/schema/index.ts';
import { asc, eq, isNull } from 'drizzle-orm';
import { EmpleadoSchema } from './empleados.schema';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { darDeBajaTx } from '#lib/modulos/personal/personal.server.ts';
import { fechaDesdeInput, fechaInput } from '#lib/utils/fechas.ts';

export const getEmpleadosOpciones = query(async () => {
	return db
		.select({ id: empleados.id, nombre: empleados.nombre, apellido: empleados.apellido })
		.from(empleados)
		.where(eq(empleados.activo, true))
		.orderBy(asc(empleados.nombre));
});

export const getEmpleados = query(async () => {
	await requirePermission('configuracion', 'view');
	return await db
		.select({
			id: empleados.id,
			nombre: empleados.nombre,
			apellido: empleados.apellido,
			email: empleados.email,
			telefono: empleados.telefono,
			dni: empleados.dni,
			direccion: empleados.direccion,
			fecha_ingreso: empleados.fecha_ingreso,
			activo: empleados.activo,
			usuario: { id: usuarios.id, username: usuarios.username }
		})
		.from(empleados)
		.leftJoin(usuarios, eq(usuarios.empleado_id, empleados.id))
		.where(eq(empleados.activo, true))
		.orderBy(empleados.apellido);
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

export const crearEmpleado = form(EmpleadoSchema, async (data) => {
	await requirePermission('configuracion', 'edit');
	const [empleado] = await db
		.insert(empleados)
		.values({
			nombre: data.nombre,
			apellido: data.apellido,
			email: data.email || null,
			telefono: data.telefono || null,
			dni: data.dni || null,
			direccion: data.direccion || null,
			fecha_ingreso: data.fecha_ingreso ? fechaDesdeInput(data.fecha_ingreso) : null
		})
		.returning();

	getEmpleados().refresh();
	return { success: true, empleado };
});

export const actualizarEmpleado = form(
	v.object({
		id: v.pipe(v.string(), v.transform(Number), v.number()),
		...EmpleadoSchema.entries
	}),
	async (data) => {
		await requirePermission('configuracion', 'edit');
		const { id, ...updateData } = data;

		const [empleado] = await db
			.update(empleados)
			.set({
				nombre: updateData.nombre,
				apellido: updateData.apellido,
				email: updateData.email || null,
				telefono: updateData.telefono || null,
				dni: updateData.dni || null,
				direccion: updateData.direccion || null,
				fecha_ingreso: updateData.fecha_ingreso ? fechaDesdeInput(updateData.fecha_ingreso) : null
			})
			.where(eq(empleados.id, id))
			.returning();

		getEmpleados().refresh();
		return { success: true, empleado };
	}
);

export const eliminarEmpleado = command(
	v.pipe(v.string(), v.transform(Number), v.number()),
	async (id) => {
		const actor = await requirePermission('configuracion', 'edit');
		await db.transaction((tx) =>
			darDeBajaTx(tx, { id, fecha: fechaInput(), motivo: null, desactivar_usuario: false }, actor)
		);

		getEmpleados().refresh();
		return { success: true };
	}
);
