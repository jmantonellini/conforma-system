import { A4, ANCHO_UTIL, COLOR, Documento, MARGEN, generarPdf } from '#lib/server/pdf/base.ts';
import type { ImagenPdf } from '#lib/server/pdf/imagenes.ts';
import { importeEnLetras } from '#lib/server/pdf/letras.ts';

export type DatosPdfFactura = {
	titulo: string;
	letra: 'A' | 'B';
	codigoArca: number;
	puntoVenta: number;
	numero: number | null;
	fecha: Date;
	conPeriodo: boolean;
	servicioDesde: Date;
	servicioHasta: Date;
	vencimientoPago: Date;
	empresa: {
		razonSocial: string;
		cuit: string;
		direccion: string | null;
		ingresosBrutos: string | null;
		inicioActividades: Date | null;
		logo: ImagenPdf | null;
	};
	cliente: {
		razonSocial: string;
		documento: string;
		etiquetaDocumento: string;
		condicionIva: string;
		domicilio: string | null;
		condicionVenta: string;
	};
	asociada: string | null;
	lineas: {
		descripcion: string;
		cantidad: number;
		precio: number;
		alicuota: string;
		subtotal: number;
		subtotalConIva: number;
	}[];
	totales: [string, number][];
	total: number;
	ivaContenido: number | null;
	observaciones: string | null;
	cae: string | null;
	caeVencimiento: Date | null;
	qr: string | null;
	simulada: boolean;
};

const fecha = (valor: Date) =>
	valor.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
const decimales = new Intl.NumberFormat('es-AR', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});
const cantidad = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
const pesos = (valor: number) => `$ ${decimales.format(valor)}`;

function encajar(imagen: ImagenPdf, anchoMax: number, altoMax: number) {
	const escala = Math.min(anchoMax / imagen.ancho, altoMax / imagen.alto);
	return { ancho: imagen.ancho * escala, alto: imagen.alto * escala };
}

export function renderizarFactura(d: DatosPdfFactura) {
	const doc = new Documento('fac');
	const p = doc.actual;
	const derecha = A4.ancho - MARGEN;
	const centro = A4.ancho / 2;
	const alto = 50;
	const arriba = MARGEN + 6;

	p.texto(
		MARGEN,
		MARGEN,
		ANCHO_UTIL,
		5,
		d.simulada ? 'SIMULADA · SIN VALIDEZ FISCAL' : 'ORIGINAL',
		{
			tamano: 9,
			alinear: 'center',
			color: d.simulada ? COLOR.marca : COLOR.tinta,
			espaciado: 1
		}
	);
	p.rect(MARGEN, arriba, ANCHO_UTIL, alto, COLOR.blanco, COLOR.tinta);
	p.rect(centro - 0.15, arriba + 16, 0.3, alto - 16, COLOR.tinta);
	p.rect(centro - 8, arriba, 16, 16, COLOR.blanco, COLOR.tinta);
	p.texto(centro - 8, arriba + 1, 16, 10, d.letra, { tamano: 26, alinear: 'center' });
	p.texto(centro - 8, arriba + 11, 16, 4, `COD. ${String(d.codigoArca).padStart(2, '0')}`, {
		tamano: 6.5,
		alinear: 'center'
	});

	let y = arriba + 4;
	if (d.empresa.logo) {
		const { ancho, alto: altoLogo } = encajar(d.empresa.logo, 50, 14);
		p.imagen(MARGEN + 4, y, ancho, altoLogo, d.empresa.logo.datos);
		y += altoLogo + 3;
	}
	p.texto(MARGEN + 4, y, centro - MARGEN - 16, 6, d.empresa.razonSocial, {
		tamano: 11,
		ajustar: true
	});
	p.texto(
		MARGEN + 4,
		y + 6.5,
		centro - MARGEN - 16,
		arriba + alto - y - 8,
		[
			d.empresa.direccion && `Domicilio comercial: ${d.empresa.direccion}`,
			'Condición frente al IVA: IVA Responsable Inscripto'
		]
			.filter(Boolean)
			.join('\n'),
		{ tamano: 8, color: COLOR.suave, interlineado: 1.35, ajustar: true }
	);

	const xDerecha = centro + 16;
	const anchoDerecha = derecha - xDerecha - 4;
	p.texto(xDerecha, arriba + 4, anchoDerecha, 8, d.titulo.toUpperCase(), {
		tamano: 15,
		espaciado: 0.6
	});
	const datos: [string, string][] = [
		[
			'Punto de venta / Número',
			`${String(d.puntoVenta).padStart(5, '0')} - ${d.numero ? String(d.numero).padStart(8, '0') : '—'}`
		],
		['Fecha de emisión', fecha(d.fecha)],
		['CUIT', d.empresa.cuit],
		['Ingresos Brutos', d.empresa.ingresosBrutos ?? d.empresa.cuit],
		[
			'Inicio de actividades',
			d.empresa.inicioActividades ? fecha(d.empresa.inicioActividades) : '—'
		]
	];
	datos.forEach(([etiqueta, valor], i) => {
		const fila = arriba + 14 + i * 6.4;
		p.texto(xDerecha, fila, 36, 5, etiqueta, {
			tamano: 7.5,
			color: COLOR.tenue,
			vertical: 'middle'
		});
		p.texto(xDerecha + 36, fila, anchoDerecha - 36, 5, valor, {
			tamano: i === 0 ? 10 : 8.5,
			vertical: 'middle'
		});
	});

	y = arriba + alto + 2;
	if (d.conPeriodo) {
		p.rect(MARGEN, y, ANCHO_UTIL, 7, COLOR.fondo);
		p.texto(
			MARGEN + 4,
			y,
			ANCHO_UTIL - 8,
			7,
			`Período facturado desde ${fecha(d.servicioDesde)} hasta ${fecha(d.servicioHasta)}    ·    Vencimiento para el pago ${fecha(d.vencimientoPago)}`,
			{ tamano: 8, vertical: 'middle' }
		);
		y += 9;
	}

	p.rect(MARGEN, y, ANCHO_UTIL, 24, COLOR.blanco, COLOR.linea);
	const mitad = MARGEN + ANCHO_UTIL / 2 + 2;
	p.etiqueta(MARGEN + 4, y + 2.5, 80, 'Cliente', COLOR.marca);
	p.texto(MARGEN + 4, y + 6.5, ANCHO_UTIL / 2 - 8, 6, d.cliente.razonSocial, {
		tamano: 10,
		ajustar: true
	});
	p.texto(
		MARGEN + 4,
		y + 12.5,
		ANCHO_UTIL / 2 - 8,
		10,
		[`${d.cliente.etiquetaDocumento}: ${d.cliente.documento}`, d.cliente.domicilio]
			.filter(Boolean)
			.join('\n'),
		{ tamano: 8, color: COLOR.suave, ajustar: true }
	);
	p.etiqueta(mitad, y + 2.5, 80, 'Condiciones', COLOR.marca);
	p.texto(
		mitad,
		y + 6.5,
		ANCHO_UTIL / 2 - 6,
		16,
		[
			`Condición frente al IVA: ${d.cliente.condicionIva}`,
			`Condición de venta: ${d.cliente.condicionVenta}`,
			d.asociada && `Comprobante asociado: ${d.asociada}`
		]
			.filter(Boolean)
			.join('\n'),
		{ tamano: 8, color: COLOR.suave, interlineado: 1.35, ajustar: true }
	);
	y += 28;

	doc.y = y;
	const discrimina = d.letra === 'A';
	doc.y = doc.reservar(30).tabla(
		doc.y,
		discrimina
			? [
					{ titulo: 'Descripción', ancho: 74 },
					{ titulo: 'Cant.', ancho: 14, alinear: 'right' },
					{ titulo: 'Precio unit.', ancho: 26, alinear: 'right' },
					{ titulo: 'IVA', ancho: 14, alinear: 'right' },
					{ titulo: 'Subtotal', ancho: 26, alinear: 'right' },
					{ titulo: 'Subt. c/IVA', ancho: 26, alinear: 'right' }
				]
			: [
					{ titulo: 'Descripción', ancho: 104 },
					{ titulo: 'Cant.', ancho: 16, alinear: 'right' },
					{ titulo: 'Precio unit.', ancho: 30, alinear: 'right' },
					{ titulo: 'Subtotal', ancho: 30, alinear: 'right' }
				],
		d.lineas.map((l) =>
			discrimina
				? [
						l.descripcion,
						cantidad.format(l.cantidad),
						decimales.format(l.precio),
						l.alicuota,
						decimales.format(l.subtotal),
						decimales.format(l.subtotalConIva)
					]
				: [
						l.descripcion,
						cantidad.format(l.cantidad),
						decimales.format(l.precio),
						decimales.format(l.subtotalConIva)
					]
		)
	);
	doc.y += 5;

	const xTotales = derecha - 82;
	const t = doc.reservar(d.totales.length * 5.5 + 30);
	y = doc.y;
	d.totales.forEach(([etiqueta, valor], i) => {
		t.texto(xTotales, y + i * 5.5, 44, 5.5, etiqueta, {
			tamano: 8.5,
			color: COLOR.suave,
			vertical: 'middle'
		});
		t.texto(derecha - 40, y + i * 5.5, 38, 5.5, pesos(valor), {
			tamano: 9,
			alinear: 'right',
			vertical: 'middle'
		});
	});
	const yTotal = y + d.totales.length * 5.5 + 1.5;
	t.rect(xTotales - 2, yTotal, 84, 9, COLOR.tinta);
	t.texto(xTotales, yTotal, 40, 9, 'IMPORTE TOTAL', {
		tamano: 9,
		color: COLOR.blanco,
		vertical: 'middle',
		espaciado: 0.6
	});
	t.texto(derecha - 50, yTotal, 48, 9, pesos(d.total), {
		tamano: 12,
		color: COLOR.blanco,
		alinear: 'right',
		vertical: 'middle'
	});
	t.etiqueta(MARGEN, y, 90, 'Son');
	t.texto(MARGEN, y + 4, ANCHO_UTIL - 92, 12, importeEnLetras(d.total, 'Pesos'), {
		tamano: 8.5,
		color: COLOR.suave,
		ajustar: true
	});
	y = yTotal + 12;
	if (d.ivaContenido !== null) {
		t.texto(
			MARGEN,
			y,
			ANCHO_UTIL,
			9,
			`Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)\nIVA contenido: ${pesos(d.ivaContenido)}`,
			{ tamano: 8, color: COLOR.suave, interlineado: 1.35 }
		);
		y += 11;
	}
	if (d.observaciones) {
		t.etiqueta(MARGEN, y, 90, 'Observaciones');
		t.texto(MARGEN, y + 4, ANCHO_UTIL, 10, d.observaciones, {
			tamano: 8.5,
			color: COLOR.suave,
			ajustar: true
		});
		y += 15;
	}
	doc.y = y;

	const a = doc.reservar(34);
	y = Math.max(doc.y + 2, A4.alto - 22 - 32);
	a.linea(MARGEN, y, ANCHO_UTIL);
	if (d.qr) a.qr(MARGEN, y + 3, 26, d.qr);
	const xAut = MARGEN + (d.qr ? 31 : 0);
	a.texto(
		xAut,
		y + 4,
		90,
		8,
		d.simulada
			? 'Comprobante simulado'
			: d.cae
				? 'Comprobante autorizado por ARCA'
				: 'Comprobante sin CAE',
		{ tamano: 10 }
	);
	a.texto(
		xAut,
		y + 11,
		90,
		14,
		d.simulada
			? 'Generado en el entorno de pruebas. No fue enviado a ARCA y no tiene validez fiscal.'
			: 'Esta Agencia no se responsabiliza por los datos ingresados en el detalle de la operación.',
		{ tamano: 7, color: COLOR.tenue, ajustar: true }
	);
	if (d.cae) {
		a.texto(derecha - 70, y + 4, 70, 6, `CAE N°: ${d.cae}`, { tamano: 10, alinear: 'right' });
		a.texto(
			derecha - 70,
			y + 10,
			70,
			6,
			`Vencimiento del CAE: ${d.caeVencimiento ? fecha(d.caeVencimiento) : '—'}`,
			{ tamano: 9, alinear: 'right' }
		);
	}

	return generarPdf(
		doc.paginas,
		`${d.empresa.razonSocial} · CUIT ${d.empresa.cuit} · ${d.titulo} ${String(d.puntoVenta).padStart(5, '0')}-${String(d.numero ?? 0).padStart(8, '0')}`
	);
}
