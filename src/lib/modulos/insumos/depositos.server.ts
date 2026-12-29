import { error } from '@sveltejs/kit';
import { and, count, eq } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { depositos, lugares, movimientos_insumos } from '#lib/server/db/schema/index.ts';

export async function verificarDepositoSinLugaresTx(
	tx: Tx,
	depositoId: number,
	{ soloActivos }: { soloActivos: boolean }
) {
	const [{ total }] = await tx
		.select({ total: count() })
		.from(lugares)
		.where(
			and(eq(lugares.deposito_id, depositoId), soloActivos ? eq(lugares.activo, true) : undefined)
		);
	if (total) {
		error(
			400,
			`El depósito abastece ${total === 1 ? 'a 1 lugar' : `a ${total} lugares`} de entrega. Pasalos a otro depósito primero`
		);
	}
}

export async function guardarDepositoTx(
	tx: Tx,
	id: number | undefined,
	valores: { codigo: string; nombre: string; direccion: string | null; activo: boolean }
) {
	if (!id) {
		await tx.insert(depositos).values(valores);
		return;
	}
	const [actual] = await tx
		.select({ predeterminado: depositos.predeterminado })
		.from(depositos)
		.where(eq(depositos.id, id))
		.for('update')
		.limit(1);
	if (!actual) error(404, 'Depósito no encontrado');
	if (actual.predeterminado && !valores.activo) {
		error(400, 'Elegí otro depósito predeterminado antes de desactivar este');
	}
	if (!valores.activo) await verificarDepositoSinLugaresTx(tx, id, { soloActivos: true });
	await tx.update(depositos).set(valores).where(eq(depositos.id, id));
}

export async function marcarPredeterminadoTx(tx: Tx, depositoId: number) {
	const [deposito] = await tx
		.select({ activo: depositos.activo })
		.from(depositos)
		.where(eq(depositos.id, depositoId))
		.limit(1);
	if (!deposito) error(404, 'Depósito no encontrado');
	if (!deposito.activo) error(400, 'Activá el depósito antes de hacerlo predeterminado');
	await tx
		.update(depositos)
		.set({ predeterminado: false })
		.where(eq(depositos.predeterminado, true));
	await tx.update(depositos).set({ predeterminado: true }).where(eq(depositos.id, depositoId));
}

export async function eliminarDepositoTx(tx: Tx, depositoId: number) {
	const [deposito] = await tx
		.select({ predeterminado: depositos.predeterminado })
		.from(depositos)
		.where(eq(depositos.id, depositoId))
		.for('update')
		.limit(1);
	if (!deposito) error(404, 'Depósito no encontrado');
	if (deposito.predeterminado) error(400, 'No se puede eliminar el depósito predeterminado');
	const [usado] = await tx
		.select({ id: movimientos_insumos.id })
		.from(movimientos_insumos)
		.where(eq(movimientos_insumos.deposito_id, depositoId))
		.limit(1);
	if (usado) error(400, 'El depósito tiene movimientos: desactivalo en lugar de eliminarlo');
	await verificarDepositoSinLugaresTx(tx, depositoId, { soloActivos: false });
	await tx.delete(depositos).where(eq(depositos.id, depositoId));
}
