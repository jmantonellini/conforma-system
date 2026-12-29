import { expect, it, vi } from 'vitest';
import { load } from './+layout.server';

vi.mock('#lib/modulos/configuracion/usuarios.remote.ts', () => ({
	getCurrentUser: async () => ({ id: 1, rol: null })
}));
vi.mock('#lib/modulos/configuracion/roles.remote.ts', () => ({ getPermisosByRol: vi.fn() }));
vi.mock('#lib/server/empresa.ts', () => ({ obtenerEmpresa: async () => undefined }));
vi.mock('#lib/server/auth/permissions.ts', () => ({ accesoDe: () => ({ tipo: 'libre' }) }));

it('no manda el id de sesión al navegador', async () => {
	const datos = await load({
		cookies: { get: () => 'id-secreto' },
		url: new URL('http://localhost/')
	} as never);
	expect(datos).toMatchObject({ user: { id: 1 } });
	expect(JSON.stringify(datos)).not.toContain('id-secreto');
});
