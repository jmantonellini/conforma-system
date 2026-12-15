import { A4, ANCHO_UTIL, COLOR, Documento, MARGEN, generarPdf } from '#lib/server/pdf/base.ts';
import type { ImagenPdf } from '#lib/server/pdf/imagenes.ts';
import { importeEnLetras } from '#lib/server/pdf/letras.ts';

export type DatosPdfRecibo = {
	codigo: string;
	fecha: Date;
	moneda: 'ARS' | 'USD';
	tipoCambio: number | null;
	total: number;
	anulado: boolean;
	comprobanteExterno: string | null;
	observaciones: string | null;
	empresa: {
		razonSocial: string;
		cuit: string | null;
		direccion: string | null;
		telefono: string | null;
		email: string | null;
		logo: ImagenPdf | null;
	};
	cliente: {
		razonSocial: string;
		cuit: string | null;
		direccion: string | null;
	};
	medios: { medio: string; detalle: string; importe: number }[];
	imputaciones: { pedido: string; importe: number; descontado: string }[];
	aCuenta: number;
};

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

export function renderizarRecibo(d: DatosPdfRecibo) {
	const simbolo = d.moneda === 'USD' ? 'US$' : '$';
	const importe = (valor: number) => `${simbolo} ${decimales.format(valor)}`;
	const doc = new Documento('rec');
	const p = doc.actual;
	const derecha = A4.ancho - MARGEN;

	if (d.empresa.logo) {
		const { ancho, alto } = encajar(d.empresa.logo, 55, 16);
		p.imagen(MARGEN, MARGEN, ancho, alto, d.empresa.logo.datos);
	} else {
		p.texto(MARGEN, MARGEN, 90, 10, d.empresa.razonSocial, { tamano: 16 });
	}
	p.texto(derecha - 85, MARGEN - 1, 85, 9, 'RECIBO', {
		tamano: 20,
		color: COLOR.marca,
		alinear: 'right',
		espaciado: 1
	});
	p.texto(derecha - 85, MARGEN + 8, 85, 6, d.codigo, { tamano: 12, alinear: 'right' });

	const meta: [string, string][] = [
		['Fecha', fecha(d.fecha)],
		['Moneda', d.moneda === 'USD' ? 'Dólares (USD)' : 'Pesos (ARS)'],
		...(d.tipoCambio
			? [['Tipo de cambio', `US$ 1 = $ ${decimales.format(d.tipoCambio)}`] as [string, string]]
			: []),
		...(d.comprobanteExterno
			? [['Comprobante Manager', d.comprobanteExterno] as [string, string]]
			: [])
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

	if (d.anulado) {
		p.rect(MARGEN, y, ANCHO_UTIL, 8, COLOR.marca);
		p.texto(MARGEN, y, ANCHO_UTIL, 8, 'RECIBO ANULADO', {
			tamano: 10,
			color: COLOR.blanco,
			alinear: 'center',
			vertical: 'middle',
			espaciado: 1
		});
		y += 11;
	}

	p.rect(MARGEN, y, ANCHO_UTIL, 27, COLOR.fondo);
	const mitad = MARGEN + ANCHO_UTIL / 2 + 2;
	p.etiqueta(MARGEN + 4, y + 3, 80, 'Recibimos de', COLOR.marca);
	p.texto(MARGEN + 4, y + 7.5, 85, 6, d.cliente.razonSocial, { tamano: 11, ajustar: true });
	p.texto(
		MARGEN + 4,
		y + 13.5,
		85,
		12,
		[d.cliente.cuit && `CUIT ${d.cliente.cuit}`, d.cliente.direccion].filter(Boolean).join('\n') ||
			'—',
		{ tamano: 8, color: COLOR.suave, ajustar: true }
	);
	p.etiqueta(mitad, y + 3, 80, 'La suma de', COLOR.marca);
	p.texto(mitad, y + 7.5, ANCHO_UTIL / 2 - 6, 7, importe(d.total), { tamano: 14 });
	p.texto(
		mitad,
		y + 15,
		ANCHO_UTIL / 2 - 6,
		10,
		importeEnLetras(d.total, d.moneda === 'USD' ? 'Dólares' : 'Pesos'),
		{ tamano: 8, color: COLOR.suave, ajustar: true }
	);
	y += 33;

	p.texto(MARGEN, y, ANCHO_UTIL, 6, 'Medios de cobro', { tamano: 11 });
	doc.y = y + 7;
	doc.y = doc.reservar(20).tabla(
		doc.y,
		[
			{ titulo: 'Medio', ancho: 30 },
			{ titulo: 'Detalle', ancho: 110 },
			{ titulo: 'Importe', ancho: 40, alinear: 'right' }
		],
		[
			...d.medios.map((m) => [m.medio, m.detalle, importe(m.importe)]),
			['Total', '', importe(d.total)]
		]
	);
	doc.y += 7;

	if (d.imputaciones.length || d.aCuenta > 0.009) {
		const t = doc.reservar(24);
		t.texto(MARGEN, doc.y, ANCHO_UTIL, 6, 'Aplicado a', { tamano: 11 });
		doc.y = t.tabla(
			doc.y + 7,
			[
				{ titulo: 'Pedido o factura', ancho: 60 },
				{ titulo: 'Importe', ancho: 60, alinear: 'right' },
				{ titulo: 'Descontado', ancho: 60, alinear: 'right' }
			],
			[
				...d.imputaciones.map((i) => [i.pedido, importe(i.importe), i.descontado]),
				...(d.aCuenta > 0.009 ? [['A cuenta del cliente', importe(d.aCuenta), '']] : [])
			]
		);
		doc.y += 7;
	}

	if (d.observaciones) {
		const o = doc.reservar(18);
		o.etiqueta(MARGEN, doc.y, 90, 'Observaciones');
		o.texto(MARGEN, doc.y + 4, ANCHO_UTIL, 12, d.observaciones, {
			tamano: 8.5,
			color: COLOR.suave,
			ajustar: true
		});
		doc.y += 18;
	}

	const f = doc.reservar(30);
	y = Math.max(doc.y + 10, A4.alto - 22 - 26);
	f.linea(derecha - 70, y + 14, 70, COLOR.tinta);
	f.texto(derecha - 70, y + 15.5, 70, 5, 'Firma y aclaración', {
		tamano: 8,
		color: COLOR.suave,
		alinear: 'center'
	});
	f.texto(MARGEN, y + 12, 90, 8, 'Documento no válido como factura.', {
		tamano: 7.5,
		color: COLOR.tenue
	});

	return generarPdf(
		doc.paginas,
		`${d.empresa.razonSocial}${d.empresa.cuit ? ` · CUIT ${d.empresa.cuit}` : ''} · Recibo ${d.codigo}`
	);
}
