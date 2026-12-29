import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { conDb } from '#lib/server/db/prueba-datos.ts';
import { sesiones, usuarios } from '#lib/server/db/schema/index.ts';
import { usuarioDeSesion } from '#lib/server/auth/permissions.ts';
import { verificarCredenciales } from './ingreso.server';

const pedido = vi.hoisted(() => ({ sesion: '' }));

vi.mock('$app/server', () => ({
	getRequestEvent: () => ({ cookies: { get: () => pedido.sesion }, locals: {} })
}));
vi.mock('#lib/server/db/index.ts', async (original) => {
	const { baseEnTransaccion } = await import('#lib/server/db/prueba-mock.ts');
	return baseEnTransaccion(original);
});

const ingresar = (username: string, password: string) =>
	verificarCredenciales({ username, password, inquilino: { tipo: 'libre' }, ip: '1.1.1.1' });

afterEach(() => vi.restoreAllMocks());

describe('ingreso', () => {
	it('compara contra un hash del mismo costo aunque el usuario no exista', () =>
		conDb(async () => {
			const comparar = vi.spyOn(bcrypt, 'compare');
			await expect(ingresar('no-existe', 'x')).rejects.toMatchObject({ status: 400 });
			expect(comparar).toHaveBeenCalledTimes(1);
			expect(bcrypt.getRounds(comparar.mock.calls[0][1])).toBe(10);
		}));

	it('los ingresos correctos no cuentan y los fallidos frenan', () =>
		conDb(async ({ tx, empresa }) => {
			const { id, username } = empresa.usuario;
			await tx
				.update(usuarios)
				.set({ password_hash: bcrypt.hashSync('clave', 4) })
				.where(eq(usuarios.id, id));
			for (let i = 0; i < 12; i++) {
				await expect(ingresar(username, 'clave')).resolves.toMatchObject({ id });
			}
			for (let i = 0; i < 10; i++) {
				await expect(ingresar(username, 'mal')).rejects.toMatchObject({ status: 400 });
			}
			await expect(ingresar(username, 'clave')).rejects.toMatchObject({
				status: 429,
				body: { message: expect.stringContaining('Demasiados intentos') }
			});
		}));
});

it('un usuario desactivado no puede usar su sesión; sin dato cuenta como activo', () =>
	conDb(async ({ tx, empresa }) => {
		const { id } = empresa.usuario;
		pedido.sesion = crypto.randomUUID();
		await tx
			.insert(sesiones)
			.values({ id: pedido.sesion, user_id: id, expires_at: new Date(Date.now() + 60_000) });
		for (const activo of [true, null]) {
			await tx.update(usuarios).set({ activo }).where(eq(usuarios.id, id));
			await expect(usuarioDeSesion()).resolves.toMatchObject({ id });
		}
		await tx.update(usuarios).set({ activo: false }).where(eq(usuarios.id, id));
		await expect(usuarioDeSesion()).resolves.toBeNull();
	}));
