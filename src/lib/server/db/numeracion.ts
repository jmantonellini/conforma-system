import { getTableName, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { Tx } from '#lib/server/db/index.ts';

export async function siguienteCorrelativo(
	tx: Pick<Tx, 'execute'>,
	tabla: 'ordenes_entrega' | 'ordenes_compra'
) {
	await tx.execute(
		sql`SELECT pg_advisory_xact_lock(hashtext(${tabla} || ':' || empresa_actual()))`
	);
	const { rows } = await tx.execute<{ ultimo: number }>(
		sql`SELECT ultimo_numero(${tabla}) AS ultimo`
	);
	return rows[0].ultimo + 1;
}

export async function siguienteNumero(tx: Tx, columna: PgColumn, prefijo: string) {
	const tabla = getTableName(columna.table);
	await tx.execute(
		sql`SELECT pg_advisory_xact_lock(hashtext(${tabla} || ':' || empresa_actual()))`
	);
	const patron = `^${prefijo}-(\\d+)$`;
	const [{ ultimo }] = await tx
		.select({
			ultimo: sql<number>`COALESCE(MAX((substring(${columna} from ${patron}))::int), 0)::int`
		})
		.from(columna.table)
		.where(sql`empresa_id = empresa_actual()`);
	return `${prefijo}-${String(ultimo + 1).padStart(5, '0')}`;
}
