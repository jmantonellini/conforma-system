import { error, json } from '@sveltejs/kit';
import * as XLSX from 'xlsx';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { leerExcel } from '#lib/server/excel.ts';
import { leerExtracto, type Celda } from '#lib/modulos/finanzas/extractos.ts';
import { proponerExtracto } from '#lib/modulos/finanzas/extractos.server.ts';

const TAMANO_MAXIMO = 10 * 1024 * 1024;

export async function POST({ request, params }) {
	await requirePermission('finanzas', 'edit');
	const archivo = (await request.formData()).get('archivo');
	if (!(archivo instanceof File) || !archivo.size) error(400, 'Elegí el archivo del extracto');
	if (archivo.size > TAMANO_MAXIMO) error(400, 'El archivo supera los 10 MB');
	if (!/\.(xlsx|xls|csv|txt)$/i.test(archivo.name)) {
		error(400, 'El extracto tiene que ser Excel (.xlsx, .xls) o CSV');
	}

	let filas: Celda[][];
	try {
		const libro = leerExcel(Buffer.from(await archivo.arrayBuffer()), {
			cellDates: true,
			raw: /\.(csv|txt)$/i.test(archivo.name)
		});
		const hoja = libro.Sheets[libro.SheetNames[0]];
		if (!hoja) error(400, 'El archivo no tiene hojas');
		filas = XLSX.utils.sheet_to_json<Celda[]>(hoja, { header: 1, raw: true, defval: null });
	} catch {
		error(400, 'No se pudo leer el archivo');
	}

	let lectura;
	try {
		lectura = leerExtracto(filas);
	} catch (e) {
		error(400, e instanceof Error ? e.message : 'No se pudo interpretar el extracto');
	}
	return json(await proponerExtracto(Number(params.id), lectura));
}
