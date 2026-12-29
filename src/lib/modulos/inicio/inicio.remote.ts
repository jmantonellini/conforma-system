import { query } from '$app/server';
import { tienePermiso, requireUsuario } from '#lib/server/auth/permissions.ts';
import { resumenEntregas } from './inicio.server';

export const getResumenInicio = query(async () => {
	const usuario = await requireUsuario();
	if (!(await tienePermiso(usuario, 'pedidos'))) return { entregasVencidas: 0, entregasSemana: 0 };
	return resumenEntregas();
});
