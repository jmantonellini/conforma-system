import { A4, ANCHO_UTIL, COLOR, Documento, MARGEN, generarPdf } from '#lib/server/pdf/base.ts';
import type { ImagenPdf } from '#lib/server/pdf/imagenes.ts';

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
	empresa: {
		razonSocial: string;
		cuit: string | null;
		direccion: string | null;
		telefono: string | null;
		email: string | null;
		logo: ImagenPdf | null;
	};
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

const fecha = (valor: Date) =>
	valor.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
const decimales = new Intl.NumberFormat('es-AR', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

function encajar(imagen: ImagenPdf, anchoMax: number, altoMax: number) {
	const escala = Math.min(anchoMax / imagen.ancho, altoMax / imagen.alto);
	return { ancho: imagen.ancho * escala, alto: imagen.alto * escala };
}

export function renderizarOrdenCompra(d: DatosPdfOrdenCompra) {
	const simbolo = d.moneda === 'USD' ? 'US$' : '$';
	const importe = (valor: number) => `${simbolo} ${decimales.format(valor)}`;
	const doc = new Documento('oc');
	const p = doc.actual;
	const derecha = A4.ancho - MARGEN;

	if (d.empresa.logo) {
		const { ancho, alto } = encajar(d.empresa.logo, 55, 16);
		p.imagen(MARGEN, MARGEN, ancho, alto, d.empresa.logo.datos);
	} else {
		p.texto(MARGEN, MARGEN, 90, 10, d.empresa.razonSocial, { tamano: 16 });
	}
	p.texto(derecha - 95, MARGEN - 1, 95, 9, 'ORDEN DE COMPRA', {
		tamano: 18,
		color: COLOR.marca,
		alinear: 'right',
		espaciado: 1
	});
	p.texto(derecha - 85, MARGEN + 8, 85, 6, d.codigo, { tamano: 12, alinear: 'right' });

	const meta: [string, string][] = [
		['Fecha', fecha(d.fecha)],
		...(d.entrega ? [['Entrega', fecha(d.entrega)] as [string, string]] : []),
		['Moneda', d.moneda === 'USD' ? 'Dólares (USD)' : 'Pesos (ARS)'],
		...(d.responsable ? [['Responsable', d.responsable] as [string, string]] : [])
	];
	meta.forEach(([etiqueta, valor], i) => {
		const y = MARGEN + 16 + i * 4.6;
		p.texto(derecha - 80, y, 35, 4.6, etiqueta, { tamano: 8, color: COLOR.tenue });
		p.texto(derecha - 45, y, 45, 4.6, valor, { tamano: 8.5, alinear: 'right' });
	});

	p.texto(MARGEN, MARGEN + 19, 95, 5, d.empresa.razonSocial, { tamano: 10 });
	p.texto(
		MARGEN,
		MARGEN + 24.5,
		95,
		13,
		[
			d.empresa.cuit && `CUIT ${d.empresa.cuit}`,
			d.empresa.direccion,
			[d.empresa.telefono, d.empresa.email].filter(Boolean).join(' · ')
		]
			.filter(Boolean)
			.join('\n'),
		{ tamano: 8, color: COLOR.suave }
	);

	let y = MARGEN + 40;
	p.linea(MARGEN, y, ANCHO_UTIL, COLOR.marca, 0.6);
	y += 4;

	if (d.cancelada) {
		p.rect(MARGEN, y, ANCHO_UTIL, 8, COLOR.marca);
		p.texto(MARGEN, y, ANCHO_UTIL, 8, 'ORDEN CANCELADA', {
			tamano: 10,
			color: COLOR.blanco,
			alinear: 'center',
			vertical: 'middle',
			espaciado: 1
		});
		y += 11;
	}

	p.rect(MARGEN, y, ANCHO_UTIL, 24, COLOR.fondo);
	const mitad = MARGEN + ANCHO_UTIL / 2 + 2;
	p.etiqueta(MARGEN + 4, y + 3, 80, 'Proveedor', COLOR.marca);
	p.texto(MARGEN + 4, y + 7.5, 85, 6, d.proveedor.razonSocial, { tamano: 11, ajustar: true });
	p.texto(
		MARGEN + 4,
		y + 13.5,
		85,
		10,
		[d.proveedor.cuit && `CUIT ${d.proveedor.cuit}`, d.proveedor.direccion]
			.filter(Boolean)
			.join('\n') || '—',
		{ tamano: 8, color: COLOR.suave, ajustar: true }
	);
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
				{ titulo: 'Código', ancho: 26 },
				{ titulo: 'Descripción', ancho: 84 },
				{ titulo: 'Cantidad', ancho: 22, alinear: 'right' as const },
				{ titulo: 'Precio unit.', ancho: 24, alinear: 'right' as const },
				{ titulo: 'Importe', ancho: 24, alinear: 'right' as const }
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
