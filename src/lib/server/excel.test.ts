import * as XLSX from 'xlsx';
import { expect, it } from 'vitest';
import { leerExcel } from './excel';

function planilla(ref: string) {
	const hoja = XLSX.utils.aoa_to_sheet([['codigo'], ['A1']]);
	XLSX.utils.cell_add_comment(hoja.A1, 'marca');
	const libro = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(libro, hoja, 'Hoja');
	const zip = XLSX.CFB.read(XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }), {
		type: 'buffer'
	});
	zip.FullPaths.forEach((ruta: string, i: number) => {
		if (!/comments/i.test(ruta)) return;
		const texto = Buffer.from(zip.FileIndex[i].content).toString();
		const contenido = Buffer.from(texto.replace('ref="A1" authorId', `ref="${ref}" authorId`));
		zip.FileIndex[i].content = contenido;
		zip.FileIndex[i].size = contenido.length;
	});
	return XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' } as never) as unknown as Buffer;
}

it.each(['__proto__', 'constructor', 'toString'])(
	'ignora un comentario en %s sin ensuciar los objetos compartidos',
	(ref) => {
		expect(leerExcel(planilla(ref)).Sheets.Hoja.A1.c).toBeUndefined();
		expect(({} as Record<string, unknown>).c).toBeUndefined();
		expect(Object).not.toHaveProperty('c');
		expect(Object.prototype.toString).not.toHaveProperty('c');
	}
);

it('lee un archivo normal con comentarios', () => {
	const celda = leerExcel(planilla('A1')).Sheets.Hoja.A1;
	expect(celda.v).toBe('codigo');
	expect(celda.c[0].t).toBe('marca');
});
