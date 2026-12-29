import * as XLSX from 'xlsx';
import { expect, it, vi } from 'vitest';
import { POST } from './+server';

vi.mock('#lib/server/auth/permissions.ts', () => ({
	requirePermission: async () => ({}),
	requireImportes: async () => ({})
}));

async function analizar(filas: unknown[][]) {
	const libro = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), 'Insumos');
	const cuerpo = new FormData();
	cuerpo.set(
		'archivo',
		new File([XLSX.write(libro, { type: 'array', bookType: 'xlsx' })], 'insumos.xlsx')
	);
	const request = new Request('http://localhost/insumos/importar', {
		method: 'POST',
		body: cuerpo
	});
	const respuesta = await POST({ request } as Parameters<typeof POST>[0]);
	return (await respuesta.json()).filas[0];
}

const titulos = ['codigo', 'nombre', 'tipo', 'unidad', 'costo'];
const valores = ['A1', 'Caño', 'material', 'metro', 200];

it('no inventa flete ni activo cuando el Excel no trae esas columnas', async () => {
	const fila = await analizar([titulos, valores]);
	expect(fila).toMatchObject({ codigo: 'A1', costo_unitario: 200 });
	expect(fila).not.toHaveProperty('flete_porcentaje');
	expect(fila).not.toHaveProperty('activo');
});

it('respeta flete y activo cuando vienen', async () => {
	const fila = await analizar([
		[...titulos, 'flete', 'activo'],
		[...valores, 12, 'no']
	]);
	expect(fila).toMatchObject({ flete_porcentaje: 12, activo: false });
});
