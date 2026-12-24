import { and, desc, eq, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { insumo_proveedores, insumos } from '#lib/server/db/schema/index.ts';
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
