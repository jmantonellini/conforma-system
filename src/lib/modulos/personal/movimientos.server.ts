import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { departamentos, empleados, puestos } from '#lib/server/db/schema/index.ts';
import { enSedePropia } from '#lib/server/db/sede.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { FilaPersonal } from './movimientos';
import { nombreCompleto } from './tipos';

export async function filasPersonal(): Promise<FilaPersonal[]> {
	const filas = await db
		.select({
			id: empleados.id,
			nombre: empleados.nombre,
			apellido: empleados.apellido,
			departamento: departamentos.nombre,
			puesto: puestos.nombre,
			fecha_ingreso: empleados.fecha_ingreso,
			fecha_baja: empleados.fecha_baja,
			motivo: empleados.motivo_baja,
			activo: empleados.activo
		})
		.from(empleados)
		.leftJoin(departamentos, eq(departamentos.id, empleados.departamento_id))
		.leftJoin(puestos, eq(puestos.id, empleados.puesto_id))
		.where(enSedePropia(empleados.sede_id))
		.orderBy(asc(empleados.apellido), asc(empleados.nombre), asc(empleados.id));
	return filas.map(({ fecha_ingreso, fecha_baja, activo, ...fila }) => ({
		id: fila.id,
		empleado: nombreCompleto(fila),
		departamento: fila.departamento,
		puesto: fila.puesto,
		motivo: fila.motivo,
		ingreso: fecha_ingreso && fechaInput(fecha_ingreso),
		baja: fecha_baja && fechaInput(fecha_baja),
		activo: activo !== false
	}));
}
