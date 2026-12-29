import { command, form, getRequestEvent } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { comoSistema } from '#lib/server/db/contexto.ts';
import { usuarios, sesiones, feedback } from '#lib/server/db/schema/index.ts';
import { eq } from 'drizzle-orm';
import { LoginSchema } from './auth.schema';
import { verificarCredenciales } from './ingreso.server';
import * as v from 'valibot';

export const login = form(LoginSchema, async (data) => {
	const event = getRequestEvent();

	const user = await verificarCredenciales({
		...data,
		inquilino: event.locals.inquilino ?? { tipo: 'libre' },
		ip: event.request.headers.get('cf-connecting-ip') ?? event.getClientAddress()
	});

	const sessionId = crypto.randomUUID();
	const expiresAt = new Date();
	expiresAt.setDate(expiresAt.getDate() + 30);

	await comoSistema(() =>
		Promise.all([
			db.insert(sesiones).values({ id: sessionId, user_id: user.id, expires_at: expiresAt }),
			db.update(usuarios).set({ ultimo_acceso: new Date() }).where(eq(usuarios.id, user.id))
		])
	);

	event.cookies.set('session', sessionId, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 60 * 60 * 24 * 30
	});

	console.info(`[login] Ingresó "${user.username}"`);
	return { success: true, message: 'Inicio de sesión exitoso' };
});

export const logout = command(async () => {
	const event = getRequestEvent();
	const sessionId = event.cookies.get('session');

	if (sessionId) {
		await db.delete(sesiones).where(eq(sesiones.id, sessionId));
	}

	event.cookies.delete('session', { path: '/' });

	return { success: true };
});

export const enviarFeedback = form(
	v.object({
		mensaje: v.pipe(v.string(), v.nonEmpty('El mensaje es requerido'))
	}),
	async (data) => {
		await db.insert(feedback).values({
			mensaje: data.mensaje
		});

		return { success: true };
	}
);
