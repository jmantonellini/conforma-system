import { A4, ANCHO_UTIL, COLOR, Documento, MARGEN, generarPdf } from '#lib/server/pdf/base.ts';
import {
	bandaAnulado,
	cuadroTercero,
	decimales,
	encabezado,
	fecha,
	type EmpresaPdf
} from '#lib/server/pdf/comercial.ts';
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
	empresa: EmpresaPdf;
	cliente: {
		razonSocial: string;
		cuit: string | null;
		direccion: string | null;
	};
	medios: { medio: string; detalle: string; importe: number }[];
	imputaciones: { pedido: string; importe: number; descontado: string }[];
	aCuenta: number;
};

export function renderizarRecibo(d: DatosPdfRecibo) {
	const simbolo = d.moneda === 'USD' ? 'US$' : '$';
	const importe = (valor: number) => `${simbolo} ${decimales.format(valor)}`;
	const doc = new Documento('rec');
	const p = doc.actual;
	const derecha = A4.ancho - MARGEN;

	let y = encabezado(p, d, { texto: 'RECIBO' }, (moneda) => [
		['Fecha', fecha(d.fecha)],
		moneda,
		d.tipoCambio && ['Tipo de cambio', `US$ 1 = $ ${decimales.format(d.tipoCambio)}`],
		d.comprobanteExterno && ['Comprobante Manager', d.comprobanteExterno]
	]);
	if (d.anulado) y = bandaAnulado(p, y, 'RECIBO ANULADO');

	cuadroTercero(p, y, { alto: 27, altoDatos: 12 }, 'Recibimos de', d.cliente);
	const mitad = MARGEN + ANCHO_UTIL / 2 + 2;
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
