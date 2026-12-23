import {
	ANCHO_UTIL,
	A4,
	COLOR,
	Documento,
	LIMITE_INFERIOR,
	Lienzo,
	MARGEN,
	generarPdf
} from '../../../server/pdf/base';
import type { ImagenPdf } from '../../../server/pdf/imagenes';

export type DatosPdfOrden = {
	id: number;
	trabajo: string;
	pedido: string | null;
	cliente: string | null;
	esParaStock: boolean;
	emision: Date;
	entregaEstimada: Date | null;
	cantidad: number;
	numeros: string;
	terminadas: number;
	prioridad: { nombre: string; urgente: boolean };
	responsable: string | null;
	trabajos: {
		producto: string | null;
		cantidad: number;
		medidas: Medida[];
		materiales: Material[];
	}[];
	adicionales: Material[];
	notas: string[];
	empresa: { razonSocial: string; logo: ImagenPdf | null };
	planos: { nombre: string; imagen: ImagenPdf | null }[];
	impreso: Date;
};

type Medida = {
	nombre: string;
	valores: { etiqueta: string; valor: string; unidad: string | null }[];
};

type Material = {
	codigo: string | null;
	nombre: string;
	cantidad: number;
	unidad: string;
	adicional: boolean;
};

const unidades = (n: number) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`;

const zona = { timeZone: 'America/Argentina/Buenos_Aires' } as const;
const fecha = (valor: Date) => valor.toLocaleDateString('es-AR', zona);
const fechaHora = (valor: Date) =>
	valor.toLocaleString('es-AR', { ...zona, dateStyle: 'short', timeStyle: 'short' });
const cantidad = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });

function encajar(imagen: ImagenPdf, anchoMax: number, altoMax: number) {
	const escala = Math.min(anchoMax / imagen.ancho, altoMax / imagen.alto);
	return { ancho: imagen.ancho * escala, alto: imagen.alto * escala };
}

function titulo(p: Lienzo, y: number, texto: string) {
	p.etiqueta(MARGEN, y, ANCHO_UTIL, texto, COLOR.marca);
	p.linea(MARGEN, y + 4.5, ANCHO_UTIL);
	return y + 7;
}

export function renderizarOrden(d: DatosPdfOrden) {
	const doc = new Documento('of');
	const p = doc.actual;
	const derecha = A4.ancho - MARGEN;

	if (d.empresa.logo) {
		const { ancho, alto } = encajar(d.empresa.logo, 40, 11);
		p.imagen(MARGEN, MARGEN, ancho, alto, d.empresa.logo.datos);
	} else {
		p.texto(MARGEN, MARGEN, 90, 10, d.empresa.razonSocial, { tamano: 16 });
	}
	const anchoCabecera = ANCHO_UTIL;
	p.texto(MARGEN, MARGEN + 13, anchoCabecera, 6, 'ORDEN DE FABRICACIÓN', {
		tamano: 10,
		color: COLOR.marca,
		espaciado: 1
	});
	p.texto(MARGEN, MARGEN + 18.5, anchoCabecera, 11, `OF-${d.id}`, { tamano: 26 });

	let y = MARGEN + 32;
	p.texto(MARGEN, y, ANCHO_UTIL, 7, d.trabajo, { tamano: 14, ajustar: true });
	const producto =
		d.trabajos.length > 1 ? `${d.trabajos.length} productos` : d.trabajos[0]?.producto;
	if (producto) {
		p.texto(MARGEN, y + 7, ANCHO_UTIL, 5, producto, { tamano: 9, color: COLOR.suave });
	}
	y += 14;

	const datos: [string, string, boolean?][] = [
		['Pedido', d.esParaStock ? 'Stock interno' : (d.pedido ?? 'Sin pedido')],
		['Cliente', d.esParaStock ? '—' : (d.cliente ?? '—')],
		['Emisión', fecha(d.emision)],
		['Entrega estimada', d.entregaEstimada ? fecha(d.entregaEstimada) : 'Sin fecha'],
		['Cantidad', unidades(d.cantidad)],
		['Terminadas', `${d.terminadas} de ${d.cantidad}`],
		['Prioridad', d.prioridad.nombre, d.prioridad.urgente],
		['Responsable', d.responsable ?? 'Sin asignar']
	];
	const anchoCelda = ANCHO_UTIL / 4;
	p.rect(MARGEN, y, ANCHO_UTIL, 26, COLOR.fondo);
	datos.forEach(([etiqueta, valor, destacado], i) => {
		const x = MARGEN + (i % 4) * anchoCelda + 4;
		const yCelda = y + 3 + Math.floor(i / 4) * 12;
		p.etiqueta(x, yCelda, anchoCelda - 6, etiqueta);
		p.texto(x, yCelda + 4, anchoCelda - 6, 6, valor, {
			tamano: 10,
			color: destacado ? COLOR.marca : COLOR.tinta,
			ajustar: true
		});
	});
	doc.y = y + 31;
	if (d.numeros) {
		p.etiqueta(MARGEN, doc.y, 30, 'N° grabado', COLOR.marca);
		p.texto(MARGEN + 30, doc.y - 1.5, ANCHO_UTIL - 30, 7, d.numeros, { tamano: 14, ajustar: true });
		doc.y += 10;
	}

	const seccion = (
		texto: string,
		filas: number,
		dibujar: (pagina: Lienzo, y: number) => number
	) => {
		const pagina = doc.reservar(7 + 8 + Math.min(filas, 3) * 9);
		doc.y = dibujar(pagina, titulo(pagina, doc.y, texto)) + 6;
	};

	const dibujarMedidas = (medidas: Medida[], texto: string) => {
		const porFila = Math.min(3, medidas.length);
		const separacion = 4;
		const anchoColumna = (ANCHO_UTIL - separacion * (porFila - 1)) / porFila;
		const altoFila = 6;
		const filas: Medida[][] = [];
		for (let i = 0; i < medidas.length; i += porFila) filas.push(medidas.slice(i, i + porFila));
		const altoBloque = (fila: Medida[]) =>
			8 + Math.max(...fila.map((grupo) => grupo.valores.length)) * altoFila + 2;
		let pagina = doc.reservar(7 + altoBloque(filas[0]));
		doc.y = titulo(pagina, doc.y, texto);
		for (const fila of filas) {
			const alto = altoBloque(fila);
			if (doc.y + alto > LIMITE_INFERIOR) pagina = doc.nueva();
			fila.forEach((grupo, i) => {
				const x = MARGEN + i * (anchoColumna + separacion);
				pagina.rect(x, doc.y, anchoColumna, alto, COLOR.blanco, COLOR.linea);
				pagina.rect(x, doc.y, anchoColumna, 7, COLOR.fondo);
				pagina.etiqueta(x + 3, doc.y + 1.8, anchoColumna - 6, grupo.nombre, COLOR.tinta);
				grupo.valores.forEach((medida, j) => {
					const yFila = doc.y + 9 + j * altoFila;
					pagina.texto(x + 3, yFila, anchoColumna * 0.55 - 3, 5, medida.etiqueta, {
						tamano: 9,
						color: COLOR.suave
					});
					pagina.texto(
						x + anchoColumna * 0.55,
						yFila,
						anchoColumna * 0.45 - 3,
						5,
						medida.unidad ? `${medida.valor} ${medida.unidad}` : medida.valor,
						{ tamano: 10, alinear: 'right', ajustar: true }
					);
				});
			});
			doc.y += alto + separacion;
		}
		doc.y += 2;
	};

	const dibujarMateriales = (materiales: Material[], texto: string) =>
		seccion(texto, materiales.length, (pagina, yy) =>
			pagina.tabla(
				yy,
				[
					{ titulo: 'Código', ancho: 28 },
					{ titulo: 'Insumo', ancho: 88 },
					{ titulo: 'Cantidad', ancho: 22, alinear: 'right' },
					{ titulo: 'Unidad', ancho: 28 },
					{ titulo: 'OK', ancho: 14, alinear: 'center' }
				],
				materiales.map((m) => [
					m.codigo ?? '',
					m.adicional ? `${m.nombre} · adicional del pedido` : m.nombre,
					cantidad.format(m.cantidad),
					m.unidad,
					''
				])
			)
		);

	if (d.trabajos.length > 1) {
		seccion(`Qué se fabrica · ${d.trabajos.length} productos`, d.trabajos.length, (pagina, yy) =>
			pagina.tabla(
				yy,
				[
					{ titulo: '#', ancho: 10, alinear: 'right' },
					{ titulo: 'Producto', ancho: 136 },
					{ titulo: 'Cantidad', ancho: 20, alinear: 'right' },
					{ titulo: 'Listo', ancho: 14, alinear: 'center' }
				],
				d.trabajos.map((trabajo, i) => [
					String(i + 1),
					trabajo.producto ?? 'Trabajo personalizado',
					String(trabajo.cantidad),
					''
				])
			)
		);
		d.trabajos.forEach((trabajo, i) => {
			const nombre = `${i + 1}. ${trabajo.producto ?? 'Trabajo personalizado'} · ${unidades(trabajo.cantidad)}`;
			if (trabajo.medidas.length) dibujarMedidas(trabajo.medidas, `${nombre} · Medidas`);
			if (trabajo.materiales.length)
				dibujarMateriales(trabajo.materiales, `${nombre} · Materiales`);
		});
		if (d.adicionales.length) dibujarMateriales(d.adicionales, 'Adicionales del pedido');
	} else {
		const [trabajo] = d.trabajos;
		if (trabajo?.medidas.length) dibujarMedidas(trabajo.medidas, 'Medidas y construcción');
		const materiales = [...(trabajo?.materiales ?? []), ...d.adicionales];
		if (materiales.length) dibujarMateriales(materiales, `Materiales para ${unidades(d.cantidad)}`);
	}

	if (d.notas.length) {
		const alto = Math.min(
			45,
			d.notas.reduce((t, n) => t + Math.max(1, Math.ceil(n.length / 105)), 0) * 4.8 + 2
		);
		const pagina = doc.reservar(alto + 7);
		const yy = titulo(pagina, doc.y, 'Notas de fabricación');
		pagina.texto(MARGEN, yy, ANCHO_UTIL, alto, d.notas.join('\n'), {
			tamano: 9,
			color: COLOR.suave,
			ajustar: true
		});
		doc.y = yy + alto + 6;
	}

	const paginas = [...doc.paginas];
	d.planos.forEach((plano, i) => {
		const hoja = new Lienzo(`plano${i}`);
		hoja.texto(
			MARGEN,
			MARGEN - 3,
			ANCHO_UTIL - 30,
			6,
			`Plano ${i + 1} de ${d.planos.length} · ${plano.nombre}`,
			{
				tamano: 9,
				color: COLOR.suave
			}
		);
		hoja.texto(derecha - 30, MARGEN - 3, 30, 6, `OF-${d.id}`, { tamano: 9, alinear: 'right' });
		hoja.linea(MARGEN, MARGEN + 4, ANCHO_UTIL);
		if (plano.imagen) {
			const area = { x: MARGEN, y: MARGEN + 7, ancho: ANCHO_UTIL, alto: A4.alto - MARGEN - 7 - 20 };
			const { ancho, alto } = encajar(plano.imagen, area.ancho, area.alto);
			hoja.imagen(area.x + (area.ancho - ancho) / 2, area.y, ancho, alto, plano.imagen.datos);
		} else {
			hoja.texto(
				MARGEN,
				MARGEN + 12,
				ANCHO_UTIL,
				8,
				'No se pudo cargar este plano (formato no soportado o archivo dañado).',
				{
					tamano: 10,
					color: COLOR.marca
				}
			);
		}
		paginas.push(hoja);
	});

	return generarPdf(
		paginas,
		`${d.empresa.razonSocial} · OF-${d.id} · ${d.trabajo} · Impreso el ${fechaHora(d.impreso)}`
	);
}
