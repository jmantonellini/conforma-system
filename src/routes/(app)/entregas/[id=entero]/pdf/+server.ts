import { requireEntregas } from '#lib/modulos/entregas/acceso.server.ts';
import { generarRemitoEntrega } from '#lib/modulos/entregas/pdf.server.ts';
import { responderPdf } from '#lib/server/pdf/respuesta.ts';

export async function GET({ params, url }) {
	const { acceso } = await requireEntregas('view');
	return responderPdf(url, () => generarRemitoEntrega(params.id, acceso));
}
