import { error } from '@sveltejs/kit';
import { and, count, eq } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { lugares } from '#lib/server/db/schema/index.ts';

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
