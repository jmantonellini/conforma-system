import { error } from '@sveltejs/kit';
import { and, asc, count, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import { departamentos, empleados, puestos } from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import type { DatosEstructura } from './personal.schema';
import type { TipoEstructura } from './tipos';

const ESTRUCTURA = {
	departamentos: {
		tabla: departamentos,
		columna: empleados.departamento_id,
		singular: 'departamento'
	},
	puestos: { tabla: puestos, columna: empleados.puesto_id, singular: 'puesto' }
} as const;

export async function listarEstructura(tipo: TipoEstructura, ejecutor: Ejecutor = db) {
	const { tabla, columna } = ESTRUCTURA[tipo];
	const filas = await ejecutor
		.select({ id: tabla.id, nombre: tabla.nombre, activo: tabla.activo })
		.from(tabla)
		.orderBy(asc(sql`lower(${tabla.nombre})`));
	const usos = await ejecutor
		.select({ id: columna, empleados: count() })
		.from(empleados)
		.where(and(isNotNull(columna), sql`${empleados.activo} is not false`))
		.groupBy(columna);
	const porId = new Map(usos.map((uso) => [uso.id, uso.empleados]));
	return filas.map((fila) => ({ ...fila, empleados: porId.get(fila.id) ?? 0 }));
}

export async function guardarEstructuraTx(
	tx: Tx,
	tipo: TipoEstructura,
	{ id, ...valores }: DatosEstructura
) {
	const { tabla, singular } = ESTRUCTURA[tipo];
	const [repetido] = await tx
		.select({ id: tabla.id })
		.from(tabla)
		.where(
			and(
				eq(sql`lower(${tabla.nombre})`, sql`lower(${valores.nombre})`),
				id ? ne(tabla.id, id) : undefined
			)
		)
		.limit(1);
	if (repetido) error(400, `Ya hay un ${singular} llamado ${valores.nombre}`);
	const [fila] = id
		? await tx.update(tabla).set(valores).where(eq(tabla.id, id)).returning({ id: tabla.id })
		: await tx.insert(tabla).values(valores).returning({ id: tabla.id });
	if (!fila) error(404, `No se encontró el ${singular}`);
	return fila.id;
}

export async function eliminarEstructuraTx(tx: Tx, tipo: TipoEstructura, id: number) {
	const { tabla, columna, singular } = ESTRUCTURA[tipo];
	const [usado] = await tx
		.select({ id: empleados.id })
		.from(empleados)
		.where(eq(columna, id))
		.limit(1);
	if (usado) {
		error(400, `Hay empleados con ese ${singular}: desactivalo en lugar de eliminarlo`);
	}
	await tx.delete(tabla).where(eq(tabla.id, id));
}
