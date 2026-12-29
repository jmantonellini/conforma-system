import { error, isHttpError } from '@sveltejs/kit';

export async function responderPdf(
	url: URL,
	generar: () => Promise<{ pdf: Uint8Array; nombre: string }>
) {
	try {
		const { pdf, nombre } = await generar();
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
