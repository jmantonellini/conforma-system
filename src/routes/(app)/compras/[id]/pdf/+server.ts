import { error, isHttpError } from '@sveltejs/kit';
import { puedeVerImportes, requirePermission } from '$lib/server/auth/permissions';
import { generarPdfOrdenCompra } from '$lib/modulos/compras/pdf.server';

export async function GET({ params, url }) {
	const user = await requirePermission('compras', 'view');
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) error(404, 'Orden de compra no encontrada');
	try {
		const { pdf, nombre } = await generarPdfOrdenCompra(
			id,
			await puedeVerImportes(user, 'compras')
		);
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
