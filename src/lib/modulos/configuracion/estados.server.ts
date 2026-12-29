import { error } from '@sveltejs/kit';
import { inArray } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { estados } from '#lib/server/db/schema/index.ts';

export async function flujoDeTransicionTx(tx: Tx, origenId: number, destinoId: number) {
	const filas = await tx
		.select({ flujo: estados.flujo })
		.from(estados)
		.where(inArray(estados.id, [origenId, destinoId]));
	if (filas.length !== 2) error(404, 'Estado no encontrado');
	if (filas[0].flujo !== filas[1].flujo) error(400, 'Los estados deben pertenecer al mismo flujo.');
	return filas[0].flujo;
}
