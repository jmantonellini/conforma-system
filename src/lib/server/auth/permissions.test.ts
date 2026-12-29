import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requireAlguno, requireUsuario } from './permissions';

const sesion = vi.hoisted(() => ({ usuario: null as object | null }));

vi.mock('$app/server', () => ({
	getRequestEvent: () => ({ cookies: { get: () => 'sesion' }, locals: {} })
}));
vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
vi.mock('#lib/server/db/contexto.ts', () => ({ comoSistema: async () => sesion.usuario }));

describe('permisos de la sesión', () => {
	beforeEach(() => {
		sesion.usuario = { empresa_id: 1, rol: { id: 1, nombre: 'admin' }, modulos: ['pedidos'] };
	});

	it('rechaza sin sesión con el mensaje pedido', async () => {
		sesion.usuario = null;
		await expect(requireUsuario()).rejects.toMatchObject({
			status: 401,
			body: { message: 'Sesión vencida' }
		});
		await expect(requireAlguno([['pedidos', 'view']])).rejects.toMatchObject({
			status: 401,
			body: { message: 'No autorizado' }
		});
	});

	it('alcanza con uno de los permisos', async () => {
		await expect(
			requireAlguno([
				['envios', 'edit'],
				['pedidos', 'edit']
			])
		).resolves.toBe(sesion.usuario);
	});

	it('rechaza si no tiene ninguno', async () => {
		await expect(requireAlguno([['envios', 'edit']], 'Sin permiso')).rejects.toMatchObject({
			status: 403,
			body: { message: 'Sin permiso' }
		});
	});
});
