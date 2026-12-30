import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { CLAVE_SECRETOS } from '$app/env/private';

const VERSION = 'v1';

function claveMaestra() {
	const clave = CLAVE_SECRETOS?.trim() ?? '';
	return /^[0-9a-f]{64}$/i.test(clave) ? Buffer.from(clave, 'hex') : null;
}

export const cifradoDisponible = () => claveMaestra() !== null;

function exigirClave() {
	const clave = claveMaestra();
	if (!clave) throw new Error('CLAVE_SECRETOS no está configurada');
	return clave;
}

export function cifrar(texto: string, uso: string) {
	const iv = randomBytes(12);
	const cifrador = createCipheriv('aes-256-gcm', exigirClave(), iv);
	cifrador.setAAD(Buffer.from(uso));
	const datos = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
	return [VERSION, ...[iv, cifrador.getAuthTag(), datos].map((b) => b.toString('base64url'))].join(
		'.'
	);
}

export function descifrar(cifrado: string, uso: string) {
	const [version, ...partes] = cifrado.split('.');
	if (version !== VERSION || partes.length !== 3)
		throw new Error('Secreto con formato desconocido');
	const [iv, sello, datos] = partes.map((parte) => Buffer.from(parte, 'base64url'));
	const descifrador = createDecipheriv('aes-256-gcm', exigirClave(), iv, { authTagLength: 16 });
	descifrador.setAAD(Buffer.from(uso));
	descifrador.setAuthTag(sello);
	return Buffer.concat([descifrador.update(datos), descifrador.final()]).toString('utf8');
}
