import { error } from '@sveltejs/kit';
import { inArray } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Tx } from './index';

export async function exigirExistentes(
	tx: Pick<Tx, 'select'>,
	tabla: PgTable & { id: PgColumn },
	ids: number | null | undefined | (number | null | undefined)[],
	mensaje: string
) {
	const buscados = [...new Set([ids].flat().filter((id) => id !== null && id !== undefined))];
	if (!buscados.length) return;
	const encontrados = await tx
		.select({ id: tabla.id })
		.from(tabla as PgTable)
		.where(inArray(tabla.id, buscados));
	if (encontrados.length !== buscados.length) error(404, mensaje);
}
