import { ARCA_CUIT, ARCA_CERT, ARCA_EMPRESA_ID, ARCA_PRIVATE_KEY } from '$app/env/private';
import { error } from '@sveltejs/kit';
import { Arca } from '@arcasdk/core';
import { contextoActual } from '#lib/server/db/contexto.ts';
import { esCuitValido } from '#lib/utils/cuit.ts';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let cliente: { clave: string; arca: Arca } | null = null;

export function arcaConfigurada() {
	const cuit = ARCA_CUIT?.trim();
	return Boolean(cuit && esCuitValido(cuit) && ARCA_CERT?.trim() && ARCA_PRIVATE_KEY?.trim());
}

export function esEmpresaArca() {
	const contexto = contextoActual();
	return contexto.tipo === 'empresa' && contexto.empresaId === Number(ARCA_EMPRESA_ID?.trim() || 1);
}

export function exigirEmpresaArca() {
	if (!esEmpresaArca()) {
		error(400, 'La facturación electrónica con ARCA no está habilitada para tu empresa');
	}
}

export async function clienteArca() {
	const cuit = ARCA_CUIT?.trim();
	const cert = ARCA_CERT?.replace(/\\n/g, '\n').trim();
	const key = ARCA_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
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
