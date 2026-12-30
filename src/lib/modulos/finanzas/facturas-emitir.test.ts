import { beforeEach, expect, it, vi } from 'vitest';
import { conEmpresa } from '#lib/server/db/contexto.ts';
import { emitirFactura, eliminarFactura, reintentarFactura } from './facturas.remote';

const base = vi.hoisted(() => ({ usos: 0 }));

vi.mock('$app/server', () => {
	const remota =
		(type: string) =>
		(...argumentos: unknown[]) =>
			Object.assign(argumentos.at(-1) as object, { __: { type } });
	return { command: remota('command'), query: remota('query'), form: remota('form') };
});
vi.mock('#lib/server/auth/permissions.ts', () => ({
	requirePermission: async () => ({ id: 1 })
}));
vi.mock('#lib/server/empresa.ts', () => ({ obtenerEmpresa: async () => ({ punto_venta_fe: 1 }) }));
vi.mock('#lib/modulos/pedidos/pedidos.remote.ts', () => ({}));
vi.mock('#lib/server/integraciones/arca-facturacion.ts', () => ({
	facturacionSimulada: () => false
}));
vi.mock('#lib/server/integraciones/arca-credenciales.ts', () => ({
	credencialPropia: async () => null,
	credencialServidor: () => null,
	esEmpresaDelServidor: () => false
}));
vi.mock('#lib/server/db/index.ts', () => ({
	db: new Proxy(
		{},
		{
			get() {
				base.usos++;
				throw new Error('no debía usar la base');
			}
		}
	)
}));

beforeEach(() => {
	base.usos = 0;
});

it('sin certificado de ARCA, emitir en real falla antes de crear la factura', async () => {
	await expect(conEmpresa(2, () => emitirFactura({} as never))).rejects.toMatchObject({
		status: 400,
		body: { message: expect.stringContaining('todavía no está conectada con ARCA') }
	});
	expect(base.usos).toBe(0);
	await expect(conEmpresa(2, () => eliminarFactura(1))).rejects.toMatchObject({ status: 400 });
	expect(base.usos).toBe(0);
	await expect(conEmpresa(2, () => reintentarFactura(1))).rejects.toBeDefined();
});
