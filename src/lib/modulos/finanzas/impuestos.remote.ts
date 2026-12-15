import { query } from '$app/server';
import * as v from 'valibot';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { datosPeriodo, PERIODO } from './impuestos.server';

export const getImpuestos = query(v.pipe(v.string(), v.regex(PERIODO)), async (periodo) => {
	await requirePermission('finanzas', 'view');
	return datosPeriodo(periodo);
});
