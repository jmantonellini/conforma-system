import { createPrivateKey, generateKeyPair, X509Certificate } from 'node:crypto';
import { promisify } from 'node:util';
import { error } from '@sveltejs/kit';
import forge from 'node-forge';

const sinAcentos = (texto: string) =>
	texto
		.normalize('NFD')
		.replace(/[^\x20-\x7e]/g, '')
		.trim();

export async function generarSolicitud(empresa: { cuit: string; razon_social: string }) {
	const { privateKey } = await promisify(generateKeyPair)('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { type: 'spki', format: 'pem' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
	});
	const clave = forge.pki.privateKeyFromPem(privateKey);
	const pedido = forge.pki.createCertificationRequest();
	pedido.publicKey = forge.pki.setRsaPublicKey(clave.n, clave.e);
	pedido.setSubject([
		{ name: 'countryName', value: 'AR' },
		{ name: 'organizationName', value: sinAcentos(empresa.razon_social).slice(0, 64) || 'Empresa' },
		{ name: 'commonName', value: 'conforma' },
		{ name: 'serialNumber', value: `CUIT ${empresa.cuit}` }
	]);
	pedido.sign(clave, forge.md.sha256.create());
	return { clave: privateKey, csr: forge.pki.certificationRequestToPem(pedido) };
}

export function vencimientoCertificado(pem: string) {
	try {
		return new Date(new X509Certificate(pem).validTo);
	} catch {
		return null;
	}
}

export function leerCertificado(texto: string) {
	let certificado: X509Certificate;
	try {
		certificado = new X509Certificate(texto.trim());
	} catch {
		error(400, 'El archivo no es un certificado. Subí el .crt que descargaste de ARCA.');
	}
	if (/CN=Computadores Test/i.test(certificado.issuer)) {
		error(400, 'Ese certificado es de homologación (pruebas). Hace falta el de producción.');
	}
	const cuit = /serialNumber=CUIT\s*(\d{11})/i.exec(certificado.subject)?.[1];
	if (!cuit) error(400, 'El certificado no tiene un CUIT: no parece emitido por ARCA.');
	return {
		pem: certificado.toString(),
		cuit,
		alias: /^CN=(.+)$/m.exec(certificado.subject)?.[1] ?? null,
		vence: new Date(certificado.validTo),
		esDe: (clave: string) => certificado.checkPrivateKey(createPrivateKey(clave))
	};
}

export function leerClavePrivada(texto: string) {
	try {
		return createPrivateKey(texto.trim()).export({ type: 'pkcs8', format: 'pem' }).toString();
	} catch {
		error(400, 'La clave privada no se puede leer. Tiene que ser el .key, sin contraseña.');
	}
}
