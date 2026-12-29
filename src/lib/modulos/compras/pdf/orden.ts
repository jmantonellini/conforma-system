import { A4, ANCHO_UTIL, COLOR, Documento, MARGEN, generarPdf } from '#lib/server/pdf/base.ts';
import {
	bandaAnulado,
	cuadroTercero,
	decimales,
	encabezado,
	fecha,
	type EmpresaPdf
} from '#lib/server/pdf/comercial.ts';

export type DatosPdfOrdenCompra = {
	codigo: string;
	fecha: Date;
	entrega: Date | null;
	moneda: 'ARS' | 'USD';
	estado: string;
	cancelada: boolean;
	conImportes: boolean;
	condiciones: string | null;
	lugarEntrega: string | null;
	observaciones: string | null;
	generadaPor: string | null;
	responsable: string | null;
	total: number;
	empresa: EmpresaPdf;
	proveedor: {
		razonSocial: string;
		cuit: string | null;
		direccion: string | null;
		contacto: string | null;
	};
	lineas: {
		codigo: string;
		descripcion: string;
		cantidad: string;
		precio: number;
		importe: number;
	}[];
};

const POR_BLOQUE = 18;

export function renderizarOrdenCompra(d: DatosPdfOrdenCompra) {
	const simbolo = d.moneda === 'USD' ? 'US$' : '$';
	const importe = (valor: number) => `${simbolo} ${decimales.format(valor)}`;
	const doc = new Documento('oc');
	const p = doc.actual;
	const derecha = A4.ancho - MARGEN;

	let y = encabezado(p, d, { texto: 'ORDEN DE COMPRA', ancho: 95, tamano: 18 }, (moneda) => [
		['Fecha', fecha(d.fecha)],
		d.entrega && ['Entrega', fecha(d.entrega)],
		moneda,
		d.responsable && ['Responsable', d.responsable]
	]);
	if (d.cancelada) y = bandaAnulado(p, y, 'ORDEN CANCELADA');

	cuadroTercero(p, y, { alto: 24, altoDatos: 10 }, 'Proveedor', d.proveedor);
	const mitad = MARGEN + ANCHO_UTIL / 2 + 2;
	p.etiqueta(mitad, y + 3, 80, 'Condiciones', COLOR.marca);
	p.texto(
		mitad,
		y + 7.5,
		ANCHO_UTIL / 2 - 6,
		15,
		[
			d.condiciones && `Pago: ${d.condiciones}`,
			d.lugarEntrega && `Entrega: ${d.lugarEntrega}`,
			d.proveedor.contacto && `Contacto: ${d.proveedor.contacto}`
		]
			.filter(Boolean)
			.join('\n') || '—',
		{ tamano: 8.5, color: COLOR.suave, ajustar: true }
	);
	y += 30;

	const columnas = d.conImportes
		? [
				{ titulo: 'Código', ancho: 24 },
				{ titulo: 'Descripción', ancho: 72 },
				{ titulo: 'Cantidad', ancho: 26, alinear: 'right' as const },
				{ titulo: 'Precio unit.', ancho: 28, alinear: 'right' as const },
				{ titulo: 'Importe', ancho: 30, alinear: 'right' as const }
			]
		: [
				{ titulo: 'Código', ancho: 30 },
				{ titulo: 'Descripción', ancho: 120 },
				{ titulo: 'Cantidad', ancho: 30, alinear: 'right' as const }
			];
	const filas = d.lineas.map((l) =>
		d.conImportes
			? [l.codigo, l.descripcion, l.cantidad, importe(l.precio), importe(l.importe)]
			: [l.codigo, l.descripcion, l.cantidad]
	);
	if (d.conImportes) filas.push(['', 'Total', '', '', importe(d.total)]);

	doc.y = y;
	for (let inicio = 0; inicio < filas.length; inicio += POR_BLOQUE) {
		const bloque = filas.slice(inicio, inicio + POR_BLOQUE);
		const lienzo = inicio === 0 ? doc.actual : doc.reservar(bloque.length * 7 + 12);
		doc.y = lienzo.tabla(doc.y, columnas, bloque);
		if (inicio + POR_BLOQUE < filas.length) doc.nueva();
	}
	doc.y += 7;

	if (d.observaciones) {
		const o = doc.reservar(22);
		o.etiqueta(MARGEN, doc.y, 90, 'Observaciones');
		o.texto(MARGEN, doc.y + 4, ANCHO_UTIL, 16, d.observaciones, {
			tamano: 8.5,
			color: COLOR.suave,
			ajustar: true
		});
		doc.y += 22;
	}

	const f = doc.reservar(30);
	y = Math.max(doc.y + 10, A4.alto - 22 - 26);
	f.linea(derecha - 70, y + 14, 70, COLOR.tinta);
	f.texto(
		derecha - 70,
		y + 15.5,
		70,
		5,
		d.generadaPor ? `Autorizó: ${d.generadaPor}` : 'Firma y aclaración',
		{
			tamano: 8,
			color: COLOR.suave,
			alinear: 'center'
		}
	);
	f.texto(
		MARGEN,
		y + 10,
		100,
		10,
		`Citar ${d.codigo} en el remito y la factura.\nDocumento no válido como factura.`,
		{ tamano: 7.5, color: COLOR.tenue }
	);

	return generarPdf(
		doc.paginas,
		`${d.empresa.razonSocial}${d.empresa.cuit ? ` · CUIT ${d.empresa.cuit}` : ''} · Orden de compra ${d.codigo}`
	);
}
