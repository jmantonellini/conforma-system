import { env } from '$env/dynamic/private';
import { Arca } from '@arcasdk/core';
import { esCuitValido } from '$lib/utils/cuit';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let cliente: { clave: string; arca: Arca } | null = null;

export function arcaConfigurada() {
	const cuit = env.ARCA_CUIT?.trim();
	return Boolean(
		cuit && esCuitValido(cuit) && env.ARCA_CERT?.trim() && env.ARCA_PRIVATE_KEY?.trim()
	);
}

export async function clienteArca() {
	const cuit = env.ARCA_CUIT?.trim();
	const cert = env.ARCA_CERT?.replace(/\\n/g, '\n').trim();
	const key = env.ARCA_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
	if (!cuit || !esCuitValido(cuit) || !cert || !key) {
		throw new Error('La conexión de producción con ARCA no está configurada.');
	}
	const clave = `${cuit}:${cert.length}:${key.length}`;
	if (cliente?.clave === clave) return cliente.arca;

	const ticketPath = join(tmpdir(), 'conforma-system-arca-tickets');
	await mkdir(ticketPath, { recursive: true, mode: 0o700 });
	const arca = new Arca({ cuit: Number(cuit), cert, key, production: true, ticketPath });
	cliente = { clave, arca };
	return arca;
}
