import { error } from '@sveltejs/kit';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import {
	contactos,
	insumo_presentaciones,
	insumo_proveedores,
	insumos,
	proveedores
} from '#lib/server/db/schema/index.ts';
import { ocultar } from '#lib/server/auth/permissions.ts';
import type { Moneda } from '#lib/utils/moneda.ts';

export const esProveedorHabitual = and(
	eq(insumo_proveedores.insumo_id, insumos.id),
	eq(insumo_proveedores.preferido, true)
);

export async function bloquearInsumoTx(tx: Tx, insumoId: number) {
	const [insumo] = await tx
		.select({ id: insumos.id })
		.from(insumos)
		.where(eq(insumos.id, insumoId))
		.for('update');
	return insumo;
}

export async function quitarPreferidoTx(tx: Tx, insumoId: number) {
	await tx
		.update(insumo_proveedores)
		.set({ preferido: false })
		.where(and(eq(insumo_proveedores.insumo_id, insumoId), eq(insumo_proveedores.preferido, true)));
}

export async function asegurarPreferidoTx(tx: Tx, insumoId: number) {
	const [primero] = await tx
		.select({ id: insumo_proveedores.id, preferido: insumo_proveedores.preferido })
		.from(insumo_proveedores)
		.where(eq(insumo_proveedores.insumo_id, insumoId))
		.orderBy(
			desc(insumo_proveedores.preferido),
			sql`${insumo_proveedores.ultima_compra} desc nulls last`,
			desc(insumo_proveedores.id)
		)
		.limit(1);
	if (!primero || primero.preferido) return;
	await tx
		.update(insumo_proveedores)
		.set({ preferido: true })
		.where(eq(insumo_proveedores.id, primero.id));
}

export async function asignarProveedorHabitualTx(tx: Tx, insumoId: number, proveedorId: number) {
	await bloquearInsumoTx(tx, insumoId);
	await quitarPreferidoTx(tx, insumoId);
	await tx
		.insert(insumo_proveedores)
		.values({ insumo_id: insumoId, proveedor_id: proveedorId, preferido: true })
		.onConflictDoUpdate({
			target: [
				insumo_proveedores.empresa_id,
				insumo_proveedores.insumo_id,
				insumo_proveedores.proveedor_id
			],
			set: { preferido: true }
		});
}

export async function registrarCompraProveedorTx(
	tx: Tx,
	compra: {
		insumo_id: number;
		proveedor_id: number;
		codigo_proveedor: string | null;
		presentacion_id: number | null;
		precio_base: number;
		moneda: Moneda;
		fecha: Date;
	}
) {
	await bloquearInsumoTx(tx, compra.insumo_id);
	const conPrecio = compra.precio_base > 0;
	await tx
		.insert(insumo_proveedores)
		.values({
			insumo_id: compra.insumo_id,
			proveedor_id: compra.proveedor_id,
			codigo_proveedor: compra.codigo_proveedor,
			presentacion_id: compra.presentacion_id,
			ultimo_precio: conPrecio ? compra.precio_base : null,
			moneda: compra.moneda,
			ultima_compra: compra.fecha
		})
		.onConflictDoUpdate({
			target: [
				insumo_proveedores.empresa_id,
				insumo_proveedores.insumo_id,
				insumo_proveedores.proveedor_id
			],
			set: {
				...(compra.codigo_proveedor ? { codigo_proveedor: compra.codigo_proveedor } : {}),
				...(conPrecio ? { ultimo_precio: compra.precio_base, moneda: compra.moneda } : {}),
				presentacion_id: compra.presentacion_id,
				ultima_compra: compra.fecha
			},
			setWhere: sql`${insumo_proveedores.ultima_compra} is null or ${insumo_proveedores.ultima_compra} <= excluded.ultima_compra`
		});
	await asegurarPreferidoTx(tx, compra.insumo_id);
}

export async function proveedoresDeInsumo(
	ejecutor: Ejecutor,
	insumoId: number,
	conImportes: boolean
) {
	const filas = await ejecutor
		.select({
			id: insumo_proveedores.id,
			proveedor_id: insumo_proveedores.proveedor_id,
			nombre: contactos.razon_social,
			codigo_proveedor: insumo_proveedores.codigo_proveedor,
			presentacion_id: insumo_proveedores.presentacion_id,
			ultimo_precio: insumo_proveedores.ultimo_precio,
			moneda: insumo_proveedores.moneda,
			ultima_compra: insumo_proveedores.ultima_compra,
			preferido: insumo_proveedores.preferido
		})
		.from(insumo_proveedores)
		.innerJoin(proveedores, eq(proveedores.id, insumo_proveedores.proveedor_id))
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(eq(insumo_proveedores.insumo_id, insumoId))
		.orderBy(desc(insumo_proveedores.preferido), asc(contactos.razon_social));
	return conImportes ? filas : filas.map((fila) => ocultar(fila, ['ultimo_precio']));
}

export async function guardarProveedorInsumoTx(
	tx: Tx,
	{
		id: filaId,
		insumo_id,
		ultimo_precio,
		moneda,
		preferido,
		...datos
	}: {
		id?: number;
		insumo_id: number;
		proveedor_id: number;
		codigo_proveedor: string;
		presentacion_id?: number | null;
		ultimo_precio?: number | null;
		moneda: Moneda;
		preferido: boolean;
	},
	conImportes: boolean
) {
	if (!(await bloquearInsumoTx(tx, insumo_id))) error(404, 'Insumo no encontrado');
	const [proveedor] = await tx
		.select({ id: proveedores.id })
		.from(proveedores)
		.where(eq(proveedores.id, datos.proveedor_id))
		.limit(1);
	if (!proveedor) error(404, 'Proveedor no encontrado');
	const [repetido] = await tx
		.select({ id: insumo_proveedores.id })
		.from(insumo_proveedores)
		.where(
			and(
				eq(insumo_proveedores.insumo_id, insumo_id),
				eq(insumo_proveedores.proveedor_id, datos.proveedor_id),
				filaId ? ne(insumo_proveedores.id, filaId) : undefined
			)
		)
		.limit(1);
	if (repetido) error(400, 'Ese proveedor ya está cargado en este insumo');
	if (datos.presentacion_id) {
		const [presentacion] = await tx
			.select({ id: insumo_presentaciones.id })
			.from(insumo_presentaciones)
			.where(
				and(
					eq(insumo_presentaciones.id, datos.presentacion_id),
					eq(insumo_presentaciones.insumo_id, insumo_id)
				)
			)
			.limit(1);
		if (!presentacion) error(400, 'Elegí una presentación de este insumo');
	}
	if (preferido) await quitarPreferidoTx(tx, insumo_id);
	const valores = {
		proveedor_id: datos.proveedor_id,
		codigo_proveedor: datos.codigo_proveedor || null,
		presentacion_id: datos.presentacion_id ?? null,
		...(conImportes ? { ultimo_precio: ultimo_precio || null, moneda } : {}),
		...(preferido ? { preferido } : {})
	};
	if (filaId) {
		const [guardada] = await tx
			.update(insumo_proveedores)
			.set(valores)
			.where(and(eq(insumo_proveedores.id, filaId), eq(insumo_proveedores.insumo_id, insumo_id)))
			.returning({ id: insumo_proveedores.id });
		if (!guardada) error(404, 'El proveedor ya no está cargado en este insumo');
	} else {
		await tx.insert(insumo_proveedores).values({ ...valores, insumo_id });
	}
	await asegurarPreferidoTx(tx, insumo_id);
}

export async function quitarProveedorInsumoTx(tx: Tx, filaId: number) {
	const [quitada] = await tx
		.delete(insumo_proveedores)
		.where(eq(insumo_proveedores.id, filaId))
		.returning({ insumo_id: insumo_proveedores.insumo_id });
	if (!quitada) error(404, 'El proveedor ya no está cargado en este insumo');
	await bloquearInsumoTx(tx, quitada.insumo_id);
	await asegurarPreferidoTx(tx, quitada.insumo_id);
	return quitada.insumo_id;
}
