import { query } from '$app/server';
import { puedeVerAlgunImporte, usuarioDeSesion } from '#lib/server/auth/permissions.ts';
import { dolarBNA } from './moneda.server';

export const getDolarBNA = query(async () => {
	const usuario = await usuarioDeSesion();
	if (!usuario || !(await puedeVerAlgunImporte(usuario))) return null;
	return dolarBNA();
});
