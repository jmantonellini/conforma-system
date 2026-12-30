import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comoSistema, conEmpresa } from '#lib/server/db/contexto.ts';
import { conexionArca } from './arca';
import {
	autorizarComprobante,
	consultarComprobante,
	explicarErrorArca,
	puntosDeVentaArca,
	ultimoAutorizado
} from './arca-facturacion';
import type { ConexionArca } from './arca-credenciales';
import { consultarCuitARCA } from './arca-padron';

const entorno = vi.hoisted(() => ({
	empresa: undefined as string | undefined,
	cuit: '30541575231' as string | undefined,
	propias: new Map<number, unknown>(),
	conexiones: [] as { cuit: number; cert: string; ticketPath: string }[],
	puntos: {} as unknown
}));

vi.mock('$app/env/private', () => ({
	ARCA_CERT: 'certificado',
	ARCA_PRIVATE_KEY: 'clave',
	ARCA_FACTURACION: undefined,
	get ARCA_CUIT() {
		return entorno.cuit;
	},
	get ARCA_EMPRESA_ID() {
		return entorno.empresa;
	}
}));
vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
vi.mock('./arca-credenciales', async (original) => ({
	...(await original<object>()),
	credencialPropia: async (empresaId: number) => entorno.propias.get(empresaId) ?? null
}));
vi.mock('@arcasdk/core', () => ({
	Arca: class {
		constructor(private datos: { cuit: number; cert: string; ticketPath: string }) {}
		electronicBillingService = {
			getLastVoucher: async () => {
				entorno.conexiones.push(this.datos);
				return { cbteNro: 7 };
			},
			getSalesPoints: async () => entorno.puntos
		};
		registerScopeThirteenService = {
			getTaxpayerDetails: async () => {
				entorno.conexiones.push(this.datos);
				return null;
			}
		};
	}
}));

const propia = (cert = 'propio'): ConexionArca => ({
	estado: 'lista',
	origen: 'empresa',
	cuit: '33693450239',
	cert,
	key: 'clave propia',
	vence: null
});
const origen = async () => {
	const conexion = await conexionArca();
	return conexion.estado === 'lista' ? conexion.origen : conexion.estado;
};

beforeEach(() => {
	entorno.empresa = undefined;
	entorno.cuit = '30541575231';
	entorno.propias.clear();
	entorno.conexiones = [];
});

describe('certificado de cada empresa', () => {
	it('el del servidor es solo de una empresa: la 1 si no se configura otra', async () => {
		expect(await conEmpresa(1, origen)).toBe('servidor');
		expect(await conEmpresa(2, origen)).toBe('falta');
		expect(await comoSistema(origen)).toBe('falta');
		entorno.empresa = '';
		expect(await conEmpresa(1, origen)).toBe('servidor');
		entorno.empresa = '2';
		expect(await conEmpresa(1, origen)).toBe('falta');
		expect(await conEmpresa(2, origen)).toBe('servidor');
		entorno.empresa = 'x';
		expect(await conEmpresa(1, origen)).toBe('falta');
	});

	it('sin certificado no llega a consultar ni emitir', async () => {
		const solicitud = {} as Parameters<typeof autorizarComprobante>[1];
		for (const accion of [
			() => ultimoAutorizado(1, 1),
			() => consultarComprobante(1, 1, 1),
			() => autorizarComprobante(1, solicitud),
			() => puntosDeVentaArca()
		]) {
			await expect(conEmpresa<unknown>(2, accion)).rejects.toMatchObject({ status: 400 });
		}
		expect(entorno.conexiones).toEqual([]);
		await expect(conEmpresa(1, () => ultimoAutorizado(1, 1))).resolves.toBe(7);
	});

	it('cada una se conecta con el suyo y guarda sus accesos aparte', async () => {
		entorno.propias.set(2, propia());
		await conEmpresa(1, () => ultimoAutorizado(1, 1));
		await conEmpresa(2, () => ultimoAutorizado(1, 1));
		await conEmpresa(1, () => ultimoAutorizado(1, 1));
		const [servidor, empresa, otraVez] = entorno.conexiones;
		expect([servidor.cuit, empresa.cuit, otraVez.cuit]).toEqual([
			30541575231, 33693450239, 30541575231
		]);
		expect(empresa.ticketPath).not.toBe(servidor.ticketPath);
	});

	it('al renovarlo usa el nuevo enseguida', async () => {
		entorno.propias.set(2, propia());
		await conEmpresa(2, () => ultimoAutorizado(1, 1));
		entorno.propias.set(2, propia('renovado'));
		await conEmpresa(2, () => ultimoAutorizado(1, 1));
		expect(entorno.conexiones.map(({ cert }) => cert)).toEqual(['propio', 'renovado']);
	});

	it('el propio gana al del servidor, y si no sirve no vuelve al otro', async () => {
		entorno.propias.set(1, propia());
		expect(await conEmpresa(1, origen)).toBe('empresa');
		entorno.propias.set(1, { estado: 'vencida' });
		expect(await conEmpresa(1, origen)).toBe('vencida');
		await expect(conEmpresa(1, () => ultimoAutorizado(1, 1))).rejects.toMatchObject({
			body: { message: expect.stringContaining('vencido') }
		});
	});
});

describe('padrón', () => {
	it('sigue abierto para todas con el del servidor', async () => {
		entorno.propias.set(2, propia());
		await expect(conEmpresa(2, () => consultarCuitARCA('30541575231'))).resolves.toBeNull();
		expect(entorno.conexiones[0].cuit).toBe(30541575231);
	});

	it('sin el del servidor usa el de la empresa', async () => {
		entorno.cuit = undefined;
		entorno.propias.set(2, propia());
		await expect(conEmpresa(2, () => consultarCuitARCA('30541575231'))).resolves.toBeNull();
		await expect(conEmpresa(3, () => consultarCuitARCA('30541575231'))).rejects.toBeDefined();
	});
});

describe('probar la conexión', () => {
	const probar = () => conEmpresa(1, puntosDeVentaArca);

	it('devuelve los puntos de venta que se pueden usar', async () => {
		entorno.puntos = {
			resultGet: {
				ptoVenta: [
					{ nro: 5, bloqueado: 'N', fechaBaja: 'NULL' },
					{ nro: 6, bloqueado: 'S' },
					{ nro: 7, bloqueado: 'N', fechaBaja: '20250101' }
				]
			}
		};
		expect(await probar()).toEqual([5]);
	});

	it('no tener puntos de venta no es una falla de conexión', async () => {
		entorno.puntos = { errors: { err: [{ code: 602, msg: 'Sin Resultados' }] } };
		expect(await probar()).toEqual([]);
		entorno.puntos = { errors: { err: [{ code: 600, msg: 'Token' }] } };
		await expect(probar()).rejects.toThrow('600: Token');
	});

	it('explica los rechazos conocidos', () => {
		expect(
			explicarErrorArca('ns1:coe.notAuthorized: Computador no autorizado a acceder al servicio')
		).toContain('Administrador de Relaciones');
		expect(explicarErrorArca('El CEE ya posee un TA valido para el acceso')).toContain('más tarde');
		expect(explicarErrorArca('ns1:cms.cert.untrusted: Certificado no emitido por AC')).toContain(
			'no acepta'
		);
		expect(explicarErrorArca('timeout')).toContain('timeout');
	});
});
