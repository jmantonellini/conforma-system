import { A4, ANCHO_UTIL, COLOR, Documento, MARGEN, generarPdf } from '#lib/server/pdf/base.ts';
import {
	bandaAnulado,
	cuadroTercero,
	encajar,
	encabezado,
	fecha,
	type EmpresaPdf
} from '#lib/server/pdf/comercial.ts';
import type { ImagenPdf } from '#lib/server/pdf/imagenes.ts';

export type DatosRemito = {
	codigo: string;
	fecha: Date;
	anulada: boolean;
	ordenCompra: string | null;
	supervisor: string | null;
	recibio: string | null;
	entrego: string | null;
	firmaRecibe: ImagenPdf | null;
	firmaEntrega: ImagenPdf | null;
	empresa: EmpresaPdf;
	cliente: { razonSocial: string; cuit: string | null };
	lugar: { nombre: string; direccion: string | null };
	lineas: { codigo: string; descripcion: string; cantidad: string }[];
};

const POR_BLOQUE = 18;
const COLUMNAS = [
	{ titulo: 'Código', ancho: 30 },
	{ titulo: 'Descripción', ancho: 110 },
	{ titulo: 'Cantidad', ancho: 40, alinear: 'right' as const }
];

export function renderizarRemito(d: DatosRemito) {
	const doc = new Documento('oe');
	const p = doc.actual;
	let y = encabezado(p, { ...d, moneda: 'ARS' }, { texto: 'REMITO' }, () => [
		['Fecha', fecha(d.fecha)],
		d.ordenCompra && ['Orden de compra', d.ordenCompra],
		d.supervisor && ['Supervisor', d.supervisor]
	]);
	if (d.anulada) y = bandaAnulado(p, y, 'REMITO ANULADO');

	cuadroTercero(p, y, { alto: 24, altoDatos: 10 }, 'Cliente', { ...d.cliente, direccion: null });
	const mitad = MARGEN + ANCHO_UTIL / 2 + 2;
	p.etiqueta(mitad, y + 3, 80, 'Lugar de entrega', COLOR.marca);
	p.texto(
		mitad,
		y + 7.5,
		ANCHO_UTIL / 2 - 6,
		15,
		[d.lugar.nombre, d.lugar.direccion].filter(Boolean).join('\n'),
		{ tamano: 9, color: COLOR.suave, ajustar: true }
	);

	doc.y = y + 30;
	const filas = d.lineas.map((l) => [l.codigo, l.descripcion, l.cantidad]);
	for (let inicio = 0; inicio < filas.length; inicio += POR_BLOQUE) {
		const bloque = filas.slice(inicio, inicio + POR_BLOQUE);
		const lienzo = inicio === 0 ? doc.actual : doc.reservar(bloque.length * 7 + 12);
		doc.y = lienzo.tabla(doc.y, COLUMNAS, bloque);
		if (inicio + POR_BLOQUE < filas.length) doc.nueva();
	}

	const f = doc.reservar(40);
	const firma = Math.max(doc.y + 24, A4.alto - 44);
	const firmas = [
		[MARGEN, d.entrego ? `Entregó: ${d.entrego}` : 'Entregó', d.firmaEntrega],
		[
			A4.ancho - MARGEN - 75,
			d.recibio ? `Recibió: ${d.recibio}` : 'Recibió: firma y aclaración',
			d.firmaRecibe
		]
	] as const;
	for (const [x, texto, imagen] of firmas) {
		if (imagen) {
			const { ancho, alto } = encajar(imagen, 60, 22);
			f.imagen(x + (75 - ancho) / 2, firma - alto - 1, ancho, alto, imagen.datos);
		}
		f.linea(x, firma, 75, COLOR.tinta);
		f.texto(x, firma + 1.5, 75, 5, texto, { tamano: 8, color: COLOR.suave, alinear: 'center' });
	}
	f.texto(MARGEN, firma + 12, 100, 5, 'Documento no válido como factura.', {
		tamano: 7.5,
		color: COLOR.tenue
	});
	return generarPdf(doc.paginas, `${d.empresa.razonSocial} · Remito ${d.codigo}`);
}
