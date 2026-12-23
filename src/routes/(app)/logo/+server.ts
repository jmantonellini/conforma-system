import { error } from '@sveltejs/kit';
import { usuarioDeSesion } from '#lib/server/auth/permissions.ts';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { leerLogo } from '#lib/server/logo.ts';

export async function GET() {
	if (!(await usuarioDeSesion())) error(401, 'No autorizado');
	const empresa = await obtenerEmpresa();
	if (!empresa?.logo_key) error(404, 'La empresa no tiene logo');
	const contenido = await leerLogo(empresa.logo_key).catch(() => error(404, 'Logo no encontrado'));
	return new Response(new Uint8Array(contenido), {
		headers: {
			'Content-Type': 'image/png',
			'Cache-Control': 'private, max-age=31536000, immutable',
			'X-Content-Type-Options': 'nosniff'
		}
	});
}
