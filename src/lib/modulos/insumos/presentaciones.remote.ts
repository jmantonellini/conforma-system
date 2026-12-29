import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import {
	eliminarPresentacionTx,
	guardarPresentacionTx,
	listarPresentaciones
} from './presentaciones.server';
import { getProveedoresInsumo } from './proveedores.remote';

const id = v.pipe(v.number(), v.integer(), v.minValue(1));

export const getPresentaciones = query(async () => listarPresentaciones(db));

export const guardarPresentacion = command(
	v.object({
		id: v.optional(id),
		insumo_id: id,
		nombre: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Indicá un nombre'),
			v.maxLength(40, 'El nombre tiene hasta 40 caracteres')
		),
		factor: v.pipe(v.number(), v.minValue(0.0001, 'Indicá cuánto trae')),
		activo: v.optional(v.boolean(), true)
	}),
	async (presentacion) => {
		await requirePermission('insumos', 'edit');
		await db.transaction((tx) => guardarPresentacionTx(tx, presentacion));
		getPresentaciones().refresh();
		return { success: true };
	}
);

export const eliminarPresentacion = command(id, async (presentacionId) => {
	await requirePermission('insumos', 'edit');
	const insumoId = await db.transaction((tx) => eliminarPresentacionTx(tx, presentacionId));
	getPresentaciones().refresh();
	if (insumoId) getProveedoresInsumo(insumoId).refresh();
	return { success: true };
});
