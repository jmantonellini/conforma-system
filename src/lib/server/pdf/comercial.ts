import type { obtenerEmpresa } from '#lib/server/empresa.ts';
import { formatearCuit } from '#lib/utils/cuit.ts';
import type { Moneda } from '#lib/utils/moneda.ts';
import { A4, ANCHO_UTIL, COLOR, MARGEN, type Lienzo } from './base';
import { logoEmpresa, type ImagenPdf } from './imagenes';

export const fecha = (valor: Date) =>
	valor.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
export const decimales = new Intl.NumberFormat('es-AR', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});
export const cantidad = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });

export const unir = (partes: (string | null | undefined | false)[], separador = ', ') =>
	partes
		.map((parte) => (parte || '').trim())
		.filter(Boolean)
		.join(separador);

export async function datosEmpresa(empresa: Awaited<ReturnType<typeof obtenerEmpresa>>) {
	return {
		razonSocial: empresa?.razon_social || 'Conforma',
		cuit: empresa?.cuit ? formatearCuit(empresa.cuit) : null,
		direccion: empresa?.direccion ?? null,
		telefono: empresa?.telefono ?? null,
		email: empresa?.email ?? null,
		logo: await logoEmpresa(empresa?.logo_key)
	};
}

export type EmpresaPdf = Awaited<ReturnType<typeof datosEmpresa>>;

export function encajar(imagen: ImagenPdf, anchoMax: number, altoMax: number) {
	const escala = Math.min(anchoMax / imagen.ancho, altoMax / imagen.alto);
	return { ancho: imagen.ancho * escala, alto: imagen.alto * escala };
}

export function dibujarLogo(
	p: Lienzo,
	{ logo, razonSocial }: { logo: ImagenPdf | null; razonSocial: string },
	anchoMax: number,
	altoMax: number
) {
	if (!logo) return p.texto(MARGEN, MARGEN, 90, 10, razonSocial, { tamano: 16 });
	const { ancho, alto } = encajar(logo, anchoMax, altoMax);
	p.imagen(MARGEN, MARGEN, ancho, alto, logo.datos);
}

export function encabezado(
	p: Lienzo,
	d: { codigo: string; moneda: Moneda; empresa: EmpresaPdf },
	titulo: { texto: string; ancho?: number; tamano?: number },
	meta: (moneda: [string, string]) => ([string, string] | null | false | '' | 0)[],
	anchoEtiqueta = 35
) {
	const derecha = A4.ancho - MARGEN;
	const { ancho = 85, tamano = 20 } = titulo;
	dibujarLogo(p, d.empresa, 55, 16);
	p.texto(derecha - ancho, MARGEN - 1, ancho, 9, titulo.texto, {
		tamano,
		color: COLOR.marca,
		alinear: 'right',
		espaciado: 1
	});
	p.texto(derecha - 85, MARGEN + 8, 85, 6, d.codigo, { tamano: 12, alinear: 'right' });
	meta(['Moneda', d.moneda === 'USD' ? 'Dólares (USD)' : 'Pesos (ARS)'])
		.filter((fila) => !!fila)
		.forEach(([etiqueta, valor], i) => {
			const y = MARGEN + 16 + i * 4.6;
			p.texto(derecha - 45 - anchoEtiqueta, y, anchoEtiqueta, 4.6, etiqueta, {
				tamano: 8,
				color: COLOR.tenue
			});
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
	p.linea(MARGEN, MARGEN + 40, ANCHO_UTIL, COLOR.marca, 0.6);
	return MARGEN + 44;
}

export function bandaAnulado(p: Lienzo, y: number, texto: string) {
	p.rect(MARGEN, y, ANCHO_UTIL, 8, COLOR.marca);
	p.texto(MARGEN, y, ANCHO_UTIL, 8, texto, {
		tamano: 10,
		color: COLOR.blanco,
		alinear: 'center',
		vertical: 'middle',
		espaciado: 1
	});
	return y + 11;
}

export function cuadroTercero(
	p: Lienzo,
	y: number,
	{ alto, altoDatos }: { alto: number; altoDatos: number },
	etiqueta: string,
	tercero: { razonSocial: string; cuit: string | null; direccion: string | null }
) {
	p.rect(MARGEN, y, ANCHO_UTIL, alto, COLOR.fondo);
	p.etiqueta(MARGEN + 4, y + 3, 80, etiqueta, COLOR.marca);
	p.texto(MARGEN + 4, y + 7.5, 85, 6, tercero.razonSocial, { tamano: 11, ajustar: true });
	p.texto(
		MARGEN + 4,
		y + 13.5,
		85,
		altoDatos,
		[tercero.cuit && `CUIT ${tercero.cuit}`, tercero.direccion].filter(Boolean).join('\n') || '—',
		{ tamano: 8, color: COLOR.suave, ajustar: true }
	);
}
