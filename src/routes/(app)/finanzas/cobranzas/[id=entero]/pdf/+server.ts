import { error } from '@sveltejs/kit';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { responderPdf } from '#lib/server/pdf/respuesta.ts';
import { generarPdfRecibo } from '#lib/modulos/finanzas/recibo-pdf.server.ts';

export async function GET({ params, url }) {
	await requirePermission('finanzas', 'view');
	const id = params.id;
	if (!Number.isInteger(id) || id <= 0) error(404, 'Recibo no encontrado');
	return responderPdf(url, () => generarPdfRecibo(id));
}
