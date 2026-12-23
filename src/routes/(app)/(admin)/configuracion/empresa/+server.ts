import { requirePermission } from '#lib/server/auth/permissions.ts';
import { guardarLogo, quitarLogo } from '#lib/server/logo.ts';

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const TIPOS_LOGO = ['image/png', 'image/jpeg', 'image/webp'];

export async function POST({ request }) {
	await requirePermission('configuracion', 'edit');
	const archivo = (await request.formData()).get('logo');
	if (!(archivo instanceof File) || !TIPOS_LOGO.includes(archivo.type)) {
		return Response.json({ error: 'Usá una imagen PNG, JPEG o WebP' }, { status: 400 });
	}
	if (archivo.size > MAX_LOGO_BYTES) {
		return Response.json({ error: 'El logo no puede superar 5 MB' }, { status: 413 });
	}
	try {
		await guardarLogo(Buffer.from(await archivo.arrayBuffer()));
	} catch (cause) {
		console.error('No se pudo guardar el logo:', cause);
		return Response.json({ error: 'No se pudo guardar el logo' }, { status: 500 });
	}
	return Response.json({ success: true });
}

export async function DELETE() {
	await requirePermission('configuracion', 'edit');
	await quitarLogo();
	return new Response(null, { status: 204 });
}
