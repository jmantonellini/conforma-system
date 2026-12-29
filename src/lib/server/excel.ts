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
