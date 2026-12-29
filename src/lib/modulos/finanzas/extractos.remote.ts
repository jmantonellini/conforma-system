import { command } from '$app/server';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { db } from '#lib/server/db/index.ts';
import { AplicarSchema } from './extractos.schema';
import { aplicarExtractoTx } from './extractos.server';
import {
	getCuentas,
	getMovimientos,
	getResumenCheques,
	getUltimosMovimientos
} from './tesoreria.remote';

export const aplicarExtracto = command(AplicarSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const resultado = await db.transaction((tx) => aplicarExtractoTx(tx, data, user.id));
	await Promise.all([
		getCuentas().refresh(),
		getUltimosMovimientos().refresh(),
		getMovimientos({ cuenta_id: resultado.cuenta_id }).refresh(),
		getResumenCheques().refresh()
	]);
	return resultado;
});
