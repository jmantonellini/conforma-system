import { eq } from 'drizzle-orm';
import { ARCA_CERT, ARCA_CUIT, ARCA_EMPRESA_ID, ARCA_PRIVATE_KEY } from '$app/env/private';
import { descifrar } from '#lib/server/cifrado.ts';
import { db, type Tx } from '#lib/server/db/index.ts';
import { arca_credenciales, empresas } from '#lib/server/db/schema/index.ts';
import { esCuitValido } from '#lib/utils/cuit.ts';
import { vencimientoCertificado } from './arca-certificado';

export type Credencial = {
	estado: 'lista';
	origen: 'empresa' | 'servidor';
	cuit: string;
	cert: string;
	key: string;
	vence: Date | null;
};
export type ConexionArca = Credencial | { estado: 'falta' | 'ilegible' | 'cuit' | 'vencida' };

export const usoClaveArca = (empresaId: number) => `arca:${empresaId}`;

export function credencialServidor(): Credencial | null {
	const cuit = ARCA_CUIT?.trim();
	const cert = ARCA_CERT?.replace(/\\n/g, '\n').trim();
	const key = ARCA_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
	if (!cuit || !esCuitValido(cuit) || !cert || !key) return null;
	return {
		estado: 'lista',
		origen: 'servidor',
		cuit,
		cert,
		key,
		vence: vencimientoCertificado(cert)
	};
}

export async function credencialPropia(
	empresaId: number,
	ejecutor: Tx | typeof db = db
): Promise<ConexionArca | null> {
	const [fila] = await ejecutor
		.select({
			cuit: arca_credenciales.cuit,
			certificado: arca_credenciales.certificado,
			clave: arca_credenciales.clave_cifrada,
			vence: arca_credenciales.vence_at,
			cuit_empresa: empresas.cuit
		})
		.from(arca_credenciales)
		.innerJoin(empresas, eq(empresas.id, arca_credenciales.empresa_id))
		.where(eq(arca_credenciales.empresa_id, empresaId));
	if (!fila?.certificado || !fila.clave || !fila.cuit) return null;
	if (fila.cuit !== fila.cuit_empresa?.replace(/\D/g, '')) return { estado: 'cuit' };
	if (fila.vence && fila.vence <= new Date()) return { estado: 'vencida' };
	try {
		return {
			estado: 'lista',
			origen: 'empresa',
			cuit: fila.cuit,
			cert: fila.certificado,
			key: descifrar(fila.clave, usoClaveArca(empresaId)),
			vence: fila.vence
		};
	} catch {
		return { estado: 'ilegible' };
	}
}

export const esEmpresaDelServidor = (empresaId: number) =>
	empresaId === Number(ARCA_EMPRESA_ID?.trim() || 1);
