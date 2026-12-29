import { error } from '@sveltejs/kit';
import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { responderPdf } from '#lib/server/pdf/respuesta.ts';
import { generarPdfOrdenCompra } from '#lib/modulos/compras/pdf.server.ts';

export async function GET({ params, url }) {
	const user = await requirePermission('compras', 'view');
	const id = params.id;
	if (!Number.isInteger(id) || id <= 0) error(404, 'Orden de compra no encontrada');
	return responderPdf(url, async () =>
		generarPdfOrdenCompra(id, await puedeVerImportes(user, 'compras'))
	);
}
