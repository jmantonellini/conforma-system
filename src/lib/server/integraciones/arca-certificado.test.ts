import { createPrivateKey, createPublicKey } from 'node:crypto';
import forge from 'node-forge';
import { describe, expect, it } from 'vitest';
import {
	generarSolicitud,
	leerCertificado,
	leerClavePrivada,
	vencimientoCertificado
} from './arca-certificado';
import { emitirCertificadoDePrueba } from './arca-prueba';

const empresa = { cuit: '30541575231', razon_social: 'Señal & Compañía S.R.L.' };
const rechazo = (texto: RegExp) =>
	expect.objectContaining({
		status: 400,
		body: expect.objectContaining({ message: expect.stringMatching(texto) })
	});
const alLeer = (accion: () => unknown) => {
	try {
		return accion();
	} catch (causa) {
		return causa;
	}
};

describe('pedido de certificado', () => {
	it('lleva los datos que pide ARCA, firmado con su propia clave', async () => {
		const { clave, csr } = await generarSolicitud(empresa);
		const pedido = forge.pki.certificationRequestFromPem(csr);
		expect(pedido.verify()).toBe(true);
		expect(Object.fromEntries(pedido.subject.attributes.map((a) => [a.name, a.value]))).toEqual({
			countryName: 'AR',
			organizationName: 'Senal & Compania S.R.L.',
			commonName: 'conforma',
			serialNumber: 'CUIT 30541575231'
		});
		expect(createPrivateKey(clave).asymmetricKeyDetails?.modulusLength).toBe(2048);
		expect(createPublicKey(clave).export({ type: 'spki', format: 'pem' }).toString().trim()).toBe(
			forge.pki.publicKeyToPem(pedido.publicKey!).replace(/\r/g, '').trim()
		);
	});
});

describe('certificado de ARCA', () => {
	it('lee CUIT, nombre y vencimiento, y reconoce su clave', async () => {
		const { clave, csr } = await generarSolicitud(empresa);
		const otra = await generarSolicitud(empresa);
		const pem = emitirCertificadoDePrueba(csr);
		const certificado = leerCertificado(`\n${pem}\n`);
		expect(certificado).toMatchObject({ cuit: '30541575231', alias: 'conforma' });
		expect(certificado.vence.getTime()).toBeGreaterThan(Date.now() + 700 * 86_400_000);
		expect(vencimientoCertificado(pem)).toEqual(certificado.vence);
		expect(certificado.esDe(clave)).toBe(true);
		expect(certificado.esDe(otra.clave)).toBe(false);
		expect(leerClavePrivada(clave)).toBe(clave);
	});

	it('rechaza archivos equivocados y certificados de prueba', async () => {
		const { clave, csr } = await generarSolicitud(empresa);
		const test = emitirCertificadoDePrueba(csr, { emisor: 'Computadores Test' });
		expect(alLeer(() => leerCertificado(csr))).toEqual(rechazo(/no es un certificado/));
		expect(alLeer(() => leerCertificado(clave))).toEqual(rechazo(/no es un certificado/));
		expect(alLeer(() => leerCertificado(test))).toEqual(rechazo(/homologación/));
		expect(alLeer(() => leerClavePrivada(csr))).toEqual(rechazo(/no se puede leer/));
		expect(vencimientoCertificado('certificado')).toBeNull();
	});
});
