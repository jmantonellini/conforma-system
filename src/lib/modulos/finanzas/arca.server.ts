import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { cifradoDisponible, cifrar, descifrar } from '#lib/server/cifrado.ts';
import type { Tx } from '#lib/server/db/index.ts';
import {
	arca_credenciales,
	empresaActual,
	empresas,
	usuarios
} from '#lib/server/db/schema/index.ts';
import {
	generarSolicitud,
	leerCertificado,
	leerClavePrivada
} from '#lib/server/integraciones/arca-certificado.ts';
import {
	credencialPropia,
	credencialServidor,
	esEmpresaDelServidor,
	usoClaveArca
} from '#lib/server/integraciones/arca-credenciales.ts';
import { esCuitValido, formatearCuit } from '#lib/utils/cuit.ts';

async function empresaFiscalTx(tx: Tx) {
	const [empresa] = await tx
		.select({ id: empresas.id, cuit: empresas.cuit, razon_social: empresas.razon_social })
		.from(empresas)
		.where(eq(empresas.id, empresaActual));
	if (!empresa) error(404, 'Empresa no encontrada');
	const cuit = empresa.cuit?.replace(/\D/g, '') ?? '';
	return { ...empresa, cuit: esCuitValido(cuit) ? cuit : null };
}

async function empresaParaCertificadoTx(tx: Tx) {
	if (!cifradoDisponible()) error(400, 'Este servidor no puede guardar certificados de ARCA');
	const { cuit, ...empresa } = await empresaFiscalTx(tx);
	if (!cuit) error(400, 'Cargá primero el CUIT en Configuración > Datos de la empresa');
	return { ...empresa, cuit };
}

export async function estadoArcaTx(tx: Tx) {
	const empresa = await empresaFiscalTx(tx);
	const [fila] = await tx
		.select({
			alias: arca_credenciales.alias,
			vence: arca_credenciales.vence_at,
			cargado_at: arca_credenciales.cargado_at,
			cargado_por: usuarios.username,
			solicitud_csr: arca_credenciales.solicitud_csr,
			solicitud_at: arca_credenciales.solicitud_at
		})
		.from(arca_credenciales)
		.leftJoin(usuarios, eq(usuarios.id, arca_credenciales.cargado_por))
		.where(eq(arca_credenciales.empresa_id, empresa.id));
	const propia = await credencialPropia(empresa.id, tx);
	const servidor = !propia && esEmpresaDelServidor(empresa.id) ? credencialServidor() : null;
	return {
		cuit: empresa.cuit && formatearCuit(empresa.cuit),
		puede_guardar: cifradoDisponible(),
		estado: propia?.estado ?? servidor?.estado ?? ('falta' as const),
		del_servidor: Boolean(servidor),
		alias: propia ? (fila?.alias ?? null) : null,
		vence: propia ? (fila?.vence ?? null) : (servidor?.vence ?? null),
		cargado_at: propia ? (fila?.cargado_at ?? null) : null,
		cargado_por: propia ? (fila?.cargado_por ?? null) : null,
		solicitud: fila?.solicitud_csr ? { csr: fila.solicitud_csr, creada: fila.solicitud_at } : null
	};
}

export async function crearSolicitudTx(tx: Tx) {
	const empresa = await empresaParaCertificadoTx(tx);
	const { clave, csr } = await generarSolicitud(empresa);
	const solicitud = {
		solicitud_csr: csr,
		solicitud_clave_cifrada: cifrar(clave, usoClaveArca(empresa.id)),
		solicitud_at: new Date(),
		updated_at: new Date()
	};
	await tx
		.insert(arca_credenciales)
		.values({ empresa_id: empresa.id, ...solicitud })
		.onConflictDoUpdate({ target: arca_credenciales.empresa_id, set: solicitud });
}

export async function cargarCertificadoTx(
	tx: Tx,
	datos: { certificado: string; clave?: string },
	usuarioId: number
) {
	const empresa = await empresaParaCertificadoTx(tx);
	const certificado = leerCertificado(datos.certificado);
	if (certificado.cuit !== empresa.cuit) {
		error(
			400,
			`El certificado es del CUIT ${formatearCuit(certificado.cuit)} y la empresa tiene el ${formatearCuit(empresa.cuit)}`
		);
	}
	if (certificado.vence <= new Date()) error(400, 'Ese certificado ya está vencido');

	const [fila] = await tx
		.select({
			actual: arca_credenciales.clave_cifrada,
			solicitud: arca_credenciales.solicitud_clave_cifrada
		})
		.from(arca_credenciales)
		.where(eq(arca_credenciales.empresa_id, empresa.id))
		.for('update');
	const guardadas = [fila?.solicitud, fila?.actual].flatMap((cifrada) => {
		try {
			return cifrada ? [descifrar(cifrada, usoClaveArca(empresa.id))] : [];
		} catch {
			return [];
		}
	});
	const claves = datos.clave ? [leerClavePrivada(datos.clave)] : guardadas;
	const clave = claves.find(certificado.esDe);
	if (!clave) {
		error(
			400,
			datos.clave
				? 'La clave privada no es la de ese certificado'
				: 'El certificado no corresponde al último pedido generado acá. Si lo sacaste por tu cuenta, subí también su clave privada.'
		);
	}

	const valores = {
		cuit: certificado.cuit,
		alias: certificado.alias,
		certificado: certificado.pem,
		clave_cifrada: cifrar(clave, usoClaveArca(empresa.id)),
		vence_at: certificado.vence,
		cargado_at: new Date(),
		cargado_por: usuarioId,
		solicitud_csr: null,
		solicitud_clave_cifrada: null,
		solicitud_at: null,
		updated_at: new Date()
	};
	await tx
		.insert(arca_credenciales)
		.values({ empresa_id: empresa.id, ...valores })
		.onConflictDoUpdate({ target: arca_credenciales.empresa_id, set: valores });
}
