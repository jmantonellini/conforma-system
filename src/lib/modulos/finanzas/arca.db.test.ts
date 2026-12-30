import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import type { Tx } from '#lib/server/db/index.ts';
import { arca_credenciales, empresas } from '#lib/server/db/schema/index.ts';
import { generarSolicitud } from '#lib/server/integraciones/arca-certificado.ts';
import { credencialPropia } from '#lib/server/integraciones/arca-credenciales.ts';
import { emitirCertificadoDePrueba } from '#lib/server/integraciones/arca-prueba.ts';
import { cargarCertificadoTx, crearSolicitudTx, estadoArcaTx } from './arca.server';

const entorno = vi.hoisted(() => ({ clave: '' }));
vi.mock('$app/env/private', async (original) => ({
	...(await original<object>()),
	ARCA_CUIT: '',
	get CLAVE_SECRETOS() {
		return entorno.clave;
	}
}));

const CUIT = '30541575231';
const OTRO_CUIT = '33693450239';
const rechazo = (texto: RegExp) => ({
	status: 400,
	body: { message: expect.stringMatching(texto) }
});

const ponerCuit = (tx: Tx, id: number, cuit: string | null) =>
	tx.update(empresas).set({ cuit }).where(eq(empresas.id, id));

async function pedir(tx: Tx) {
	await crearSolicitudTx(tx);
	return (await estadoArcaTx(tx)).solicitud!.csr;
}

const conCuit = (
	probar: Parameters<typeof conBaseDePrueba>[0],
	cuit: string | null = '30-54157523-1'
) =>
	conBaseDePrueba(async (contexto) => {
		await ponerCuit(contexto.tx, contexto.empresa.id, cuit);
		await probar(contexto);
	});

beforeEach(() => {
	entorno.clave = 'a1'.repeat(32);
});

describe('certificado de ARCA de la empresa', () => {
	it('del pedido al certificado cargado, con la clave siempre cifrada', () =>
		conCuit(async ({ tx, empresa }) => {
			expect(await estadoArcaTx(tx)).toMatchObject({ estado: 'falta', solicitud: null });
			const csr = await pedir(tx);
			expect(await credencialPropia(empresa.id, tx)).toBeNull();

			await cargarCertificadoTx(
				tx,
				{ certificado: emitirCertificadoDePrueba(csr) },
				empresa.usuario.id
			);
			expect(await estadoArcaTx(tx)).toMatchObject({
				estado: 'lista',
				del_servidor: false,
				alias: 'conforma',
				cargado_por: empresa.usuario.username,
				solicitud: null
			});
			expect(await credencialPropia(empresa.id, tx)).toMatchObject({
				estado: 'lista',
				origen: 'empresa',
				cuit: CUIT,
				key: expect.stringContaining('PRIVATE KEY')
			});
			const [fila] = await tx.select().from(arca_credenciales);
			expect(JSON.stringify(fila)).not.toContain('PRIVATE KEY');
			expect(JSON.stringify(await estadoArcaTx(tx))).not.toContain(fila.clave_cifrada!);
		}));

	it('acepta un certificado propio con su clave, y rechaza una clave ajena', () =>
		conCuit(async ({ tx, empresa }) => {
			const { clave, csr } = await generarSolicitud({ cuit: CUIT, razon_social: 'X' });
			const otra = await generarSolicitud({ cuit: CUIT, razon_social: 'X' });
			const certificado = emitirCertificadoDePrueba(csr);
			const cargar = (datos: { certificado: string; clave?: string }) =>
				cargarCertificadoTx(tx, datos, empresa.usuario.id);
			await expect(cargar({ certificado })).rejects.toMatchObject(rechazo(/subí también su clave/));
			await expect(cargar({ certificado, clave: otra.clave })).rejects.toMatchObject(
				rechazo(/no es la de ese certificado/)
			);
			await cargar({ certificado, clave });
			expect(await estadoArcaTx(tx)).toMatchObject({ estado: 'lista' });
		}));

	it('rechaza el de otro CUIT y el vencido', () =>
		conCuit(async ({ tx, empresa }) => {
			const ajeno = await generarSolicitud({ cuit: OTRO_CUIT, razon_social: 'X' });
			await expect(
				cargarCertificadoTx(
					tx,
					{ certificado: emitirCertificadoDePrueba(ajeno.csr), clave: ajeno.clave },
					empresa.usuario.id
				)
			).rejects.toMatchObject(rechazo(/es del CUIT 33-69345023-9/));
			const vencido = emitirCertificadoDePrueba(await pedir(tx), { dias: -1 });
			await expect(
				cargarCertificadoTx(tx, { certificado: vencido }, empresa.usuario.id)
			).rejects.toMatchObject(rechazo(/vencido/));
		}));

	it('pedir la renovación no corta el certificado en uso', () =>
		conCuit(async ({ tx, empresa }) => {
			const primero = emitirCertificadoDePrueba(await pedir(tx), { dias: 10 });
			await cargarCertificadoTx(tx, { certificado: primero }, empresa.usuario.id);
			const antes = await credencialPropia(empresa.id, tx);
			const csr = await pedir(tx);
			expect(await credencialPropia(empresa.id, tx)).toEqual(antes);
			await cargarCertificadoTx(
				tx,
				{ certificado: emitirCertificadoDePrueba(csr) },
				empresa.usuario.id
			);
			expect(await credencialPropia(empresa.id, tx)).not.toEqual(antes);
		}));

	it('deja de servir si vence, cambia el CUIT o falta la clave del servidor', () =>
		conCuit(async ({ tx, empresa }) => {
			await cargarCertificadoTx(
				tx,
				{ certificado: emitirCertificadoDePrueba(await pedir(tx)) },
				empresa.usuario.id
			);
			const estado = async () => (await credencialPropia(empresa.id, tx))?.estado;
			entorno.clave = '';
			expect(await estado()).toBe('ilegible');
			await expect(crearSolicitudTx(tx)).rejects.toMatchObject(rechazo(/no puede guardar/));
			entorno.clave = 'a1'.repeat(32);
			await ponerCuit(tx, empresa.id, OTRO_CUIT);
			expect(await estado()).toBe('cuit');
			await ponerCuit(tx, empresa.id, CUIT);
			expect(await estado()).toBe('lista');
			await tx.update(arca_credenciales).set({ vence_at: new Date(Date.now() - 1000) });
			expect(await estado()).toBe('vencida');
		}));

	it('sin CUIT no genera el pedido', () =>
		conCuit(async ({ tx }) => {
			await expect(crearSolicitudTx(tx)).rejects.toMatchObject(rechazo(/CUIT/));
		}, null));

	it('una empresa no ve ni usa el de otra', () =>
		conCuit(async ({ tx, empresa, ajena }) => {
			const { cifrar } = await import('#lib/server/cifrado.ts');
			await tx.execute('reset role');
			await tx.insert(arca_credenciales).values({
				empresa_id: ajena.id,
				solicitud_csr: 'ajeno',
				solicitud_clave_cifrada: cifrar('ajena', `arca:${ajena.id}`)
			});
			await tx.execute('set local role conforma_app');
			expect((await estadoArcaTx(tx)).solicitud).toBeNull();
			expect(await credencialPropia(ajena.id, tx)).toBeNull();
			await pedir(tx);
			expect((await tx.select().from(arca_credenciales)).map((f) => f.empresa_id)).toEqual([
				empresa.id
			]);
		}));
});
