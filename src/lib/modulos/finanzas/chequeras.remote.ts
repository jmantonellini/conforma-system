import { command, query } from '$app/server';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import {
	chequerasConUso,
	crearChequeraTx,
	eliminarChequeraTx,
	inutilizarChequeTx,
	numeroCheque,
	proximoCheque
} from './chequeras.server';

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
	await db.transaction((tx) => crearChequeraTx(tx, data, user.id));
	await refrescar(data.cuenta_id);
});

export const eliminarChequera = command(v.number(), async (id) => {
	await requirePermission('finanzas', 'delete');
	await refrescar(await eliminarChequeraTx(db, id));
});

export const inutilizarCheque = command(
	v.object({
		chequera_id: v.number(),
		numero: numeroTexto('Indicá el número del cheque'),
		inutilizado: v.boolean()
	}),
	async (data) => {
		await requirePermission('finanzas', 'edit');
		const cuentaId = await db.transaction((tx) => inutilizarChequeTx(tx, data));
		await refrescar(cuentaId);
	}
);

async function refrescar(cuentaId: number) {
	await getChequeras(cuentaId).refresh();
}
