import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { requireEntregar } from '#lib/modulos/entregas/acceso.server.ts';
import {
	leerArchivosEntrega,
	registrarEntrega
} from '#lib/modulos/entregas/comprobantes.server.ts';
import { EntregarSchema } from '#lib/modulos/entregas/ordenes.schema.ts';

function leerDatos(id: number, valor: FormDataEntryValue | null) {
	let datos: unknown;
	try {
		datos = JSON.parse(String(valor));
	} catch {
		error(400, 'Datos inválidos');
	}
	const resultado = v.safeParse(EntregarSchema, { ...(datos as object), id });
	if (!resultado.success) error(400, resultado.issues[0].message);
	return resultado.output;
}

export async function POST({ params, request }) {
	const { user, acceso } = await requireEntregar();
	const cuerpo = await request.formData();
	const datos = leerDatos(params.id, cuerpo.get('datos'));
	if (datos.usuario_id !== user.id) error(401, 'La entrega es de otro usuario');
	await registrarEntrega(datos, leerArchivosEntrega(cuerpo), {
		acceso,
		empleadoId: user.empleado_id
	});
	return Response.json({ registrada: true });
}
