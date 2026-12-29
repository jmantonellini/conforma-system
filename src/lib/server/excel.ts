import * as XLSX from 'xlsx';
import { fechaInput } from '#lib/utils/fechas.ts';

export type ColumnaExcel<T> = {
	titulo: string;
	valor: (fila: T) => string | number | null | undefined;
	ancho?: number;
	fecha?: boolean;
};

const OBJETOS_COMPARTIDOS = [
	Object.prototype,
	...Reflect.ownKeys(Object.prototype)
		.filter((clave) => clave !== '__proto__')
		.map((clave) => Reflect.get(Object.prototype, clave) as object)
];

export function leerExcel(contenido: Buffer, opciones: XLSX.ParsingOptions = {}) {
	const previas = OBJETOS_COMPARTIDOS.map((objeto) => new Set(Reflect.ownKeys(objeto)));
	const quitarAgregadas = () =>
		OBJETOS_COMPARTIDOS.flatMap((objeto, i) =>
			Reflect.ownKeys(objeto)
				.filter((clave) => !previas[i].has(clave))
				.map((clave) => Reflect.deleteProperty(objeto, clave))
		).length;
	let agregadas: number;
	let libro: XLSX.WorkBook;
	try {
		libro = XLSX.read(contenido, { ...opciones, type: 'buffer' });
	} finally {
		agregadas = quitarAgregadas();
	}
	if (agregadas) throw new Error('El archivo Excel no es válido');
	return libro;
}

export const normalizar = (valor: unknown) =>
	String(valor ?? '')
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_|_$/g, '');

export const numero = (valor: unknown) => {
	const texto = String(valor ?? '')
		.trim()
		.replace(/%$/, '');
	return Number(texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto);
};

export const rechazar = (error: string) => Response.json({ error }, { status: 400 });

export async function importarExcel(
	request: Request,
	procesar: (cabecera: unknown[], filas: unknown[][], errores: string[]) => Response | unknown[]
) {
	const archivo = (await request.formData()).get('archivo');
	if (!(archivo instanceof File)) return rechazar('Seleccioná un archivo Excel');
	if (!/\.(xlsx|xls)$/i.test(archivo.name)) return rechazar('El archivo debe ser .xlsx o .xls');
	try {
		const libro = leerExcel(Buffer.from(await archivo.arrayBuffer()), { raw: true });
		const hoja = libro.Sheets[libro.SheetNames[0]];
		if (!hoja) return rechazar('El Excel no contiene hojas');
		const [cabecera = [], ...filas] = XLSX.utils.sheet_to_json<unknown[]>(hoja, {
			header: 1,
			raw: true,
			defval: ''
		});
		const errores: string[] = [];
		const datos = procesar(
			cabecera,
			filas.filter((fila) => fila.some((celda) => String(celda).trim() !== '')),
			errores
		);
		if (datos instanceof Response) return datos;
		if (errores.length)
			return Response.json({ error: 'El archivo tiene errores', errores }, { status: 422 });
		return Response.json({ filas: datos, cantidad: datos.length });
	} catch {
		return rechazar('No se pudo leer el archivo Excel');
	}
}

const DIA = 86_400_000;
const ORIGEN_EXCEL = Date.UTC(1899, 11, 30);

const serialFecha = (texto: string) => {
	const [anio, mes, dia] = texto.split('-').map(Number);
	return (Date.UTC(anio, mes - 1, dia) - ORIGEN_EXCEL) / DIA;
};

export const fechaExcel = (fecha: Date | string | null | undefined) =>
	fecha ? fechaInput(fecha) : null;

export function respuestaExcel<T>(
	nombre: string,
	hoja: string,
	filas: T[],
	columnas: ColumnaExcel<T>[]
) {
	const datos = [
		columnas.map((columna) => columna.titulo),
		...filas.map((fila) =>
			columnas.map((columna) => {
				const valor = columna.valor(fila);
				if (columna.fecha && typeof valor === 'string') return serialFecha(valor);
				return valor ?? '';
			})
		)
	];
	const planilla = XLSX.utils.aoa_to_sheet(datos);
	columnas.forEach((columna, indice) => {
		if (!columna.fecha) return;
		for (let fila = 1; fila <= filas.length; fila++) {
			const celda = planilla[XLSX.utils.encode_cell({ r: fila, c: indice })];
			if (celda?.t === 'n') celda.z = 'dd/mm/yyyy';
		}
	});
	planilla['!cols'] = columnas.map((columna) => ({ wch: columna.ancho ?? 14 }));
	const libro = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(libro, planilla, hoja);
	const archivo = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
	return new Response(archivo, {
		headers: {
			'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			'Content-Disposition': `attachment; filename="${nombre}.xlsx"`,
			'Cache-Control': 'no-store'
		}
	});
}
