import { DOMINIO_BASE } from '$app/env/private';
import type { RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { comoSistema } from '#lib/server/db/contexto.ts';
import { empresas } from '#lib/server/db/schema/index.ts';
import { destinoDelHost } from '#lib/modulos/plataforma/subdominio.ts';

export type EmpresaDelHost = { id: number; razon_social: string; subdominio: string };
export type Inquilino =
	| { tipo: 'libre' }
	| { tipo: 'raiz' }
	| { tipo: 'empresa'; empresa: EmpresaDelHost }
	| { tipo: 'inexistente'; subdominio: string };

const VIGENCIA_MS = 60_000;
const MAXIMO_GUARDADOS = 1000;
const cache = new Map<string, { empresa: EmpresaDelHost | null; vence: number }>();

export const olvidarSubdominios = () => cache.clear();

async function buscarPorSubdominio(subdominio: string) {
	const guardada = cache.get(subdominio);
	if (guardada && guardada.vence > Date.now()) return guardada.empresa;
	const [empresa] = await comoSistema(() =>
		db
			.select({ id: empresas.id, razon_social: empresas.razon_social })
			.from(empresas)
			.where(eq(empresas.subdominio, subdominio))
			.limit(1)
	);
	const valor = empresa ? { ...empresa, subdominio } : null;
	if (cache.size >= MAXIMO_GUARDADOS) cache.delete(cache.keys().next().value!);
	cache.set(subdominio, { empresa: valor, vence: Date.now() + VIGENCIA_MS });
	return valor;
}

export async function resolverInquilino(event: RequestEvent): Promise<Inquilino> {
	const destino = destinoDelHost(event.request.headers.get('host') ?? event.url.host, DOMINIO_BASE);
	if (destino.tipo !== 'empresa') return destino;
	const empresa = await buscarPorSubdominio(destino.subdominio);
	return empresa
		? { tipo: 'empresa', empresa }
		: { tipo: 'inexistente', subdominio: destino.subdominio };
}

export function admiteEmpresa(inquilino: Inquilino, empresaId: number) {
	if (inquilino.tipo === 'empresa') return inquilino.empresa.id === empresaId;
	return inquilino.tipo !== 'inexistente';
}
