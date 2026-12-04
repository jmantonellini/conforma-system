import { error, isHttpError } from '@sveltejs/kit';
import { requirePermission } from '$lib/server/auth/permissions';
import { generarPdfRecibo } from '$lib/modulos/finanzas/recibo-pdf.server';

export async function GET({ params, url }) {
	await requirePermission('finanzas', 'view');
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) error(404, 'Recibo no encontrado');
	try {
		const { pdf, nombre } = await generarPdfRecibo(id);
		return new Response(pdf.buffer as ArrayBuffer, {
			headers: {
				'Content-Type': 'application/pdf',
				'Content-Disposition': `${url.searchParams.has('descargar') ? 'attachment' : 'inline'}; filename="${nombre}"`
			}
		});
	} catch (e) {
		if (isHttpError(e)) throw e;
		console.error(e);
		error(500, 'No se pudo generar el PDF');
	}
}
