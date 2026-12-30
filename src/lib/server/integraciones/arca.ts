import { error } from '@sveltejs/kit';
import { Arca } from '@arcasdk/core';
import { contextoActual } from '#lib/server/db/contexto.ts';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	credencialPropia,
	credencialServidor,
	esEmpresaDelServidor,
	type ConexionArca,
	type Credencial
} from './arca-credenciales';

const clientes = new Map<string, { huella: string; arca: Arca }>();

export const MOTIVO_SIN_CONEXION: Record<Exclude<ConexionArca['estado'], 'lista'>, string> = {
	falta:
		'Tu empresa todavía no está conectada con ARCA. Cargá el certificado en Finanzas > Facturas > Conexión con ARCA.',
	ilegible: 'El certificado de ARCA no se puede usar en este servidor. Volvé a cargarlo.',
	cuit: 'El CUIT de la empresa cambió y ya no coincide con el del certificado de ARCA.',
	vencida: 'El certificado de ARCA está vencido. Renovalo para seguir facturando.'
};

export async function conexionArca(): Promise<ConexionArca> {
	const contexto = contextoActual();
	if (contexto.tipo !== 'empresa') return { estado: 'falta' };
	const propia = await credencialPropia(contexto.empresaId);
	if (propia) return propia;
	const servidor = esEmpresaDelServidor(contexto.empresaId) ? credencialServidor() : null;
	return servidor ?? { estado: 'falta' };
}

export async function exigirConexionArca() {
	const conexion = await conexionArca();
	if (conexion.estado !== 'lista') error(400, MOTIVO_SIN_CONEXION[conexion.estado]);
	return conexion;
}

export const clienteArca = async () => clienteDe(await exigirConexionArca());

export async function clientePadron() {
	const servidor = credencialServidor();
	return servidor ? clienteDe(servidor) : clienteArca();
}

async function clienteDe({ cuit, cert, key }: Credencial) {
	const huella = createHash('sha256').update(`${cuit}\n${cert}\n${key}`).digest('hex');
	const previo = clientes.get(cuit);
	if (previo?.huella === huella) return previo.arca;

	const ticketPath = join(tmpdir(), 'conforma-system-arca-tickets', huella.slice(0, 16));
	await mkdir(ticketPath, { recursive: true, mode: 0o700 });
	const arca = new Arca({ cuit: Number(cuit), cert, key, production: true, ticketPath });
	clientes.set(cuit, { huella, arca });
	return arca;
}
