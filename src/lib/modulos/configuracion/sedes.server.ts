import { error } from '@sveltejs/kit';
import { and, asc, count, desc, eq, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { depositos, empleados, facturas, sedes } from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import type { DatosSede } from './sedes.schema';

export const opcionesSedes = (ejecutor: Ejecutor) =>
	ejecutor
		.select({ id: sedes.id, nombre: sedes.nombre, activo: sedes.activo })
		.from(sedes)
		.orderBy(asc(sql`lower(${sedes.nombre})`));

export async function listarSedes(ejecutor: Ejecutor) {
	const filas = await ejecutor
		.select({
			id: sedes.id,
			nombre: sedes.nombre,
			direccion: sedes.direccion,
			punto_venta: sedes.punto_venta,
			activo: sedes.activo
		})
		.from(sedes)
		.orderBy(desc(sedes.activo), asc(sql`lower(${sedes.nombre})`));
	const abastecen = await ejecutor
		.select({ sede_id: depositos.sede_id, nombre: depositos.nombre })
		.from(depositos)
		.where(and(isNotNull(depositos.sede_id), eq(depositos.activo, true)))
		.orderBy(asc(depositos.nombre));
	const personal = await ejecutor
		.select({ sede_id: empleados.sede_id, total: count() })
		.from(empleados)
		.where(and(isNotNull(empleados.sede_id), sql`${empleados.activo} is not false`))
		.groupBy(empleados.sede_id);
	return filas.map((sede) => ({
		...sede,
		depositos: abastecen.filter((d) => d.sede_id === sede.id).map((d) => d.nombre),
		empleados: personal.find((p) => p.sede_id === sede.id)?.total ?? 0
	}));
}

export async function guardarSedeTx(tx: Tx, { id, ...valores }: DatosSede) {
	const [repetida] = await tx
		.select({ nombre: sedes.nombre, punto_venta: sedes.punto_venta })
		.from(sedes)
		.where(
			and(
				id ? ne(sedes.id, id) : undefined,
				or(
					eq(sql`lower(${sedes.nombre})`, sql`lower(${valores.nombre})`),
					valores.punto_venta ? eq(sedes.punto_venta, valores.punto_venta) : undefined
				)
			)
		)
		.limit(1);
	if (repetida) {
		error(
			400,
			valores.punto_venta && repetida.punto_venta === valores.punto_venta
				? `El punto de venta ${valores.punto_venta} ya es de ${repetida.nombre}`
				: `Ya hay una sede llamada ${valores.nombre}`
		);
	}
	const [fila] = id
		? await tx.update(sedes).set(valores).where(eq(sedes.id, id)).returning({ id: sedes.id })
		: await tx.insert(sedes).values(valores).returning({ id: sedes.id });
	if (!fila) error(404, 'Sede no encontrada');
	return fila.id;
}

export async function eliminarSedeTx(tx: Tx, id: number) {
	const [sede] = await tx
		.select({ punto_venta: sedes.punto_venta })
		.from(sedes)
		.where(eq(sedes.id, id))
		.for('update');
	if (!sede) error(404, 'Sede no encontrada');
	const usos = [
		await tx.select({ id: depositos.id }).from(depositos).where(eq(depositos.sede_id, id)).limit(1),
		await tx.select({ id: empleados.id }).from(empleados).where(eq(empleados.sede_id, id)).limit(1),
		sede.punto_venta
			? await tx
					.select({ id: facturas.id })
					.from(facturas)
					.where(eq(facturas.punto_venta, sede.punto_venta))
					.limit(1)
			: []
	];
	if (usos.some((filas) => filas.length)) {
		error(400, 'La sede tiene depósitos, empleados o facturas: desactivala en lugar de eliminarla');
	}
	await tx.delete(sedes).where(eq(sedes.id, id));
}
