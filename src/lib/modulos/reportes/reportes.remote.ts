import { query } from '$app/server';
import { opcionesConsumo } from '#lib/modulos/entregas/consumo.server.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { ConsultaReporteSchema } from './consulta';
import { reporteDe } from './reportes.server';

export const getReporte = query(ConsultaReporteSchema, reporteDe);

export const getOpcionesConsumo = query(async () => {
	await requirePermission('reportes', 'view');
	return opcionesConsumo();
});
