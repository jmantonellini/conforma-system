import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './+server';

const requirePermission = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/auth/permissions.ts', () => ({
	requirePermission,
	requireUsuario: async () => ({})
}));

const subir = (tipo: string) => {
	const datos = new FormData();
	datos.set('tipo', tipo);
	datos.set('entidad_id', '1');
	return POST({
		request: new Request('http://localhost/adjuntos', { method: 'POST', body: datos })
	} as Parameters<typeof POST>[0]);
};

describe('permiso para subir adjuntos', () => {
	beforeEach(() => {
		requirePermission.mockReset().mockRejectedValue(new Error('sin permiso'));
	});

	it.each([
		['cotizacion', 'cotizaciones'],
		['pedido', 'pedidos']
	])('quien no edita %s prueba con crear sobre el módulo', async (tipo, modulo) => {
		await subir(tipo).catch(() => {});
		expect(requirePermission.mock.calls).toEqual([
			[modulo, 'edit'],
			[modulo, 'create']
		]);
	});
});
