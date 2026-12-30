import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import {
	explicarErrorArca,
	facturacionSimulada,
	puntosDeVentaArca
} from '#lib/server/integraciones/arca-facturacion.ts';
import { mensajeError } from '#lib/utils/errores.ts';
import { CertificadoSchema } from './arca.schema';
import { cargarCertificadoTx, crearSolicitudTx, estadoArcaTx } from './arca.server';
import { getConfigFacturacion } from './facturas.remote';

export const getConexionArca = query(async () => {
	await requirePermission('finanzas', 'edit');
	return db.transaction(estadoArcaTx);
});

export const generarPedidoCertificado = command(async () => {
	await requirePermission('finanzas', 'edit');
	await db.transaction(crearSolicitudTx);
	await getConexionArca().refresh();
});

export const cargarCertificado = command(CertificadoSchema, async (datos) => {
	const usuario = await requirePermission('finanzas', 'edit');
	await db.transaction((tx) => cargarCertificadoTx(tx, datos, usuario.id));
	await Promise.all([getConexionArca().refresh(), getConfigFacturacion().refresh()]);
});

export const probarConexionArca = command(async () => {
	await requirePermission('finanzas', 'edit');
	if (facturacionSimulada()) {
		return { ok: false, mensaje: 'El sistema está en modo prueba: no se conecta con ARCA.' };
	}
	try {
		return { ok: true, puntos: await puntosDeVentaArca() };
	} catch (causa) {
		return { ok: false, mensaje: explicarErrorArca(mensajeError(causa)) };
	}
});
