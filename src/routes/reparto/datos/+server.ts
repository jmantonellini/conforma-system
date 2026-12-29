import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { requireEntregar } from '#lib/modulos/entregas/acceso.server.ts';
import { ordenesEnReparto } from '#lib/modulos/entregas/reparto.server.ts';
import type { DatosReparto } from '#lib/modulos/entregas/reparto/tipos.ts';

export async function GET() {
	const { user, acceso } = await requireEntregar();
	const [empresa, ordenes] = await Promise.all([obtenerEmpresa(), ordenesEnReparto(acceso)]);
	const nombre = [user.empleado?.nombre, user.empleado?.apellido].filter(Boolean).join(' ');
	return Response.json(
		{
			usuario: { id: user.id, nombre: nombre || user.username },
			empresa: {
				razon_social: empresa?.razon_social ?? user.empresa,
				color: empresa?.color_marca ?? null
			},
			ordenes
		} satisfies DatosReparto,
		{ headers: { 'Cache-Control': 'no-store' } }
	);
}
