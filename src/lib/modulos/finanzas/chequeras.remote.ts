import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import { chequeras } from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { cuentaActiva } from './tesoreria.server';
import { chequerasConUso, numeroCheque, numerosUsados, proximoCheque } from './chequeras.server';

const numeroTexto = (mensaje: string) =>
	v.pipe(
		v.string(),
		v.trim(),
		v.regex(/^\d{1,15}$/, mensaje),
		v.transform((valor) => numeroCheque(valor) ?? 0),
		v.minValue(1, mensaje)
	);

export const getChequeras = query(v.number(), async (cuentaId) => {
	await requirePermission('finanzas', 'view');
	return chequerasConUso(db, cuentaId);
});

export const getProximoCheque = query(
	v.object({ cuenta_id: v.number(), excluir: v.optional(v.array(v.string()), []) }),
	async ({ cuenta_id, excluir }) => {
		await requirePermission('finanzas', 'view');
		return proximoCheque(db, cuenta_id, excluir);
	}
);

const ChequeraSchema = v.pipe(
	v.object({
		cuenta_id: v.number(),
		desde: numeroTexto('Indicá el primer número de la chequera'),
		hasta: numeroTexto('Indicá el último número de la chequera')
	}),
	v.check(({ desde, hasta }) => hasta >= desde, 'El último número no puede ser menor al primero'),
	v.check(
		({ desde, hasta }) => hasta - desde < 1000,
		'Una chequera no puede tener más de 1000 cheques'
	)
);

export const crearChequera = command(ChequeraSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	await db.transaction(async (tx) => {
		await cuentaActiva(tx, data.cuenta_id, { tipo: 'banco' });
		const [pisada] = await tx
			.select({ desde: chequeras.desde, hasta: chequeras.hasta })
			.from(chequeras)
			.where(
				and(
					eq(chequeras.cuenta_id, data.cuenta_id),
					lte(chequeras.desde, data.hasta),
					gte(chequeras.hasta, data.desde)
				)
			)
			.limit(1);
		if (pisada) {
			error(400, `Se superpone con la chequera del ${pisada.desde} al ${pisada.hasta}`);
		}
		await tx.insert(chequeras).values({ ...data, usuario_id: user.id });
	});
	await refrescar(data.cuenta_id);
});

export const eliminarChequera = command(v.number(), async (id) => {
	await requirePermission('finanzas', 'delete');
	const [chequera] = await db.delete(chequeras).where(eq(chequeras.id, id)).returning();
	if (!chequera) error(404, 'Chequera no encontrada');
	await refrescar(chequera.cuenta_id);
});

export const inutilizarCheque = command(
	v.object({
		chequera_id: v.number(),
		numero: numeroTexto('Indicá el número del cheque'),
		inutilizado: v.boolean()
	}),
	async ({ chequera_id, numero, inutilizado }) => {
		await requirePermission('finanzas', 'edit');
		const cuentaId = await db.transaction(async (tx) => {
			const [chequera] = await tx
				.select()
				.from(chequeras)
				.where(eq(chequeras.id, chequera_id))
				.for('update');
			if (!chequera) error(404, 'Chequera no encontrada');
			if (numero < chequera.desde || numero > chequera.hasta) {
				error(400, `El ${numero} no es de esta chequera (${chequera.desde} al ${chequera.hasta})`);
			}
			if (inutilizado && (await numerosUsados(tx, chequera.cuenta_id)).has(numero)) {
				error(400, `El cheque N° ${numero} ya está emitido: anulalo desde su pago`);
			}
			await tx
				.update(chequeras)
				.set({
					inutilizados: inutilizado
						? sql`array_append(array_remove(${chequeras.inutilizados}, ${numero}::bigint), ${numero}::bigint)`
						: sql`array_remove(${chequeras.inutilizados}, ${numero}::bigint)`
				})
				.where(eq(chequeras.id, chequera.id));
			return chequera.cuenta_id;
		});
		await refrescar(cuentaId);
	}
);

async function refrescar(cuentaId: number) {
	await getChequeras(cuentaId).refresh();
}
