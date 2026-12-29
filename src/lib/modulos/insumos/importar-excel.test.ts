import { expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { POST } from '../../../routes/(app)/insumos/importar/+server';

vi.mock('#lib/server/auth/permissions.ts', () => ({
	requirePermission: async () => ({}),
	requireImportes: async () => ({})
}));

async function importar(filas: unknown[][], nombre = 'insumos.xlsx') {
	const libro = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), 'Hoja');
	const formData = new FormData();
	const contenido = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
	formData.append('archivo', new File([contenido], nombre));
	const request = new Request('http://localhost', { method: 'POST', body: formData });
	const respuesta = await POST({ request } as Parameters<typeof POST>[0]);
	return [respuesta.status, await respuesta.json()];
}

const CABECERA = ['Código', 'Nombre', 'Tipo', 'Unidad', 'Costo', 'Flete', 'Activo'];

it('lee importes con coma, punto o porcentaje y normaliza unidades', async () => {
	const [estado, cuerpo] = await importar([
		CABECERA,
		['A', 'Lona', 'Materia prima', 'mts', '1.234,5', '10%', 'no'],
		[],
		['B', 'Hilo', 'tela', 'Kgs', 12.75, '', 'si']
	]);
	expect(estado).toBe(200);
	expect(cuerpo.cantidad).toBe(2);
	expect(cuerpo.filas).toMatchObject([
		{
			codigo: 'A',
			tipo: 'materia_prima',
			unidad: 'metro',
			costo_unitario: 1234.5,
			flete_porcentaje: 10,
			activo: false
		},
		{ codigo: 'B', unidad: 'kg', costo_unitario: 12.75, flete_porcentaje: 0, activo: true }
	]);
});

it('informa errores de archivo, columnas y filas', async () => {
	expect(await importar([CABECERA], 'x.pdf')).toEqual([
		400,
		{ error: 'El archivo debe ser .xlsx o .xls' }
	]);
	expect(await importar([['Código', 'Nombre']])).toEqual([
		400,
		{ error: 'Faltan columnas: tipo, unidad, costo_unitario' }
	]);
	expect(await importar([CABECERA, ['', 'Lona', 'tela', 'm', 'x', 0, '']])).toEqual([
		422,
		{
			error: 'El archivo tiene errores',
			errores: ['Fila 2: código vacío', 'Fila 2: costo inválido']
		}
	]);
});
