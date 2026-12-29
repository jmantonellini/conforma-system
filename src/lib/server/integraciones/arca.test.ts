import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comoSistema, conEmpresa } from '#lib/server/db/contexto.ts';
import { esEmpresaArca } from './arca';
import { autorizarComprobante, consultarComprobante, ultimoAutorizado } from './arca-facturacion';
import { consultarCuitARCA } from './arca-padron';

const entorno = vi.hoisted(() => ({ empresa: undefined as string | undefined, conexiones: 0 }));

vi.mock('$app/env/private', () => ({
	ARCA_CUIT: '30541575231',
	ARCA_CERT: 'certificado',
	ARCA_PRIVATE_KEY: 'clave',
	ARCA_FACTURACION: undefined,
	get ARCA_EMPRESA_ID() {
		return entorno.empresa;
	}
}));
vi.mock('@arcasdk/core', () => ({
	Arca: class {
		electronicBillingService = {
			getLastVoucher: async () => {
				entorno.conexiones++;
				return { cbteNro: 7 };
			}
		};
		registerScopeThirteenService = { getTaxpayerDetails: async () => null };
	}
}));

beforeEach(() => {
	entorno.empresa = undefined;
	entorno.conexiones = 0;
});

describe('empresa dueña del certificado de ARCA', () => {
	it('es la 1 si no se configura otra', async () => {
		expect(await conEmpresa(1, esEmpresaArca)).toBe(true);
		expect(await conEmpresa(2, esEmpresaArca)).toBe(false);
		expect(await comoSistema(esEmpresaArca)).toBe(false);
		entorno.empresa = '';
		expect(await conEmpresa(1, esEmpresaArca)).toBe(true);
		entorno.empresa = '2';
		expect(await conEmpresa(1, esEmpresaArca)).toBe(false);
		expect(await conEmpresa(2, esEmpresaArca)).toBe(true);
		entorno.empresa = 'x';
		expect(await conEmpresa(1, esEmpresaArca)).toBe(false);
	});

	it('otra empresa no llega a consultar ni emitir', async () => {
		const solicitud = {} as Parameters<typeof autorizarComprobante>[1];
		for (const accion of [
			() => ultimoAutorizado(1, 1),
			() => consultarComprobante(1, 1, 1),
			() => autorizarComprobante(1, solicitud)
		]) {
			await expect(conEmpresa<unknown>(2, accion)).rejects.toMatchObject({ status: 400 });
		}
		expect(entorno.conexiones).toBe(0);
		await expect(conEmpresa(1, () => ultimoAutorizado(1, 1))).resolves.toBe(7);
	});

	it('el padrón sigue abierto para todas', async () => {
		await expect(conEmpresa(2, () => consultarCuitARCA('30541575231'))).resolves.toBeNull();
	});
});
