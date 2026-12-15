import { redondearPrecio } from '#lib/utils/precios.ts';
import type { Alicuota } from './tipos';

export const TASA_ALICUOTA: Record<Alicuota, number> = {
	'21': 0.21,
	'10.5': 0.105,
	'27': 0.27,
	'0': 0,
	exento: 0,
	no_gravado: 0
};

export const ID_ARCA_ALICUOTA: Partial<Record<Alicuota, number>> = {
	'0': 3,
	'10.5': 4,
	'21': 5,
	'27': 6
};

export const esGravada = (alicuota: Alicuota) => alicuota in ID_ARCA_ALICUOTA;

export type LineaCalculo = { cantidad: number; precio_unitario: number; alicuota: Alicuota };

export type TotalAlicuota = { alicuota: Alicuota; base: number; iva: number };

export type TotalesFactura = {
	lineas: { importe: number; neto: number; iva: number }[];
	alicuotas: TotalAlicuota[];
	neto_gravado: number;
	iva: number;
	no_gravado: number;
	exento: number;
	total: number;
};

export function calcularFactura(lineas: LineaCalculo[], preciosConIva: boolean): TotalesFactura {
	const importes = lineas.map((l) => redondearPrecio(l.cantidad * l.precio_unitario));
	const grupos = new Map<Alicuota, number>();
	lineas.forEach((linea, i) =>
		grupos.set(linea.alicuota, redondearPrecio((grupos.get(linea.alicuota) ?? 0) + importes[i]))
	);

	const alicuotas: TotalAlicuota[] = [...grupos.entries()].map(([alicuota, bruto]) => {
		const tasa = TASA_ALICUOTA[alicuota];
		if (!esGravada(alicuota) || tasa === 0) return { alicuota, base: bruto, iva: 0 };
		if (preciosConIva) {
			const base = redondearPrecio(bruto / (1 + tasa));
			return { alicuota, base, iva: redondearPrecio(bruto - base) };
		}
		return { alicuota, base: bruto, iva: redondearPrecio(bruto * tasa) };
	});

	const sumar = (filtro: (t: TotalAlicuota) => boolean, campo: 'base' | 'iva') =>
		redondearPrecio(alicuotas.filter(filtro).reduce((s, t) => s + t[campo], 0));
	const neto_gravado = sumar((t) => esGravada(t.alicuota), 'base');
	const iva = sumar(() => true, 'iva');
	const no_gravado = sumar((t) => t.alicuota === 'no_gravado', 'base');
	const exento = sumar((t) => t.alicuota === 'exento', 'base');

	return {
		lineas: lineas.map((linea, i) => {
			const tasa = esGravada(linea.alicuota) ? TASA_ALICUOTA[linea.alicuota] : 0;
			const neto = preciosConIva ? redondearPrecio(importes[i] / (1 + tasa)) : importes[i];
			const ivaLinea = preciosConIva
				? redondearPrecio(importes[i] - neto)
				: redondearPrecio(neto * tasa);
			return { importe: importes[i], neto, iva: ivaLinea };
		}),
		alicuotas: alicuotas.filter((t) => esGravada(t.alicuota)),
		neto_gravado,
		iva,
		no_gravado,
		exento,
		total: redondearPrecio(neto_gravado + iva + no_gravado + exento)
	};
}

export const fechaArca = (fecha: Date) =>
	fecha
		.toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })
		.replaceAll('-', '');

export const fechaDesdeArca = (valor: string) =>
	new Date(`${valor.slice(0, 4)}-${valor.slice(4, 6)}-${valor.slice(6, 8)}T12:00:00-03:00`);

export type DatosQr = {
	fecha: Date;
	cuit: string;
	puntoVenta: number;
	tipoArca: number;
	numero: number;
	total: number;
	documentoTipo: number;
	documento: string;
	cae: string;
};

export function urlQrArca(d: DatosQr) {
	const datos = {
		ver: 1,
		fecha: d.fecha.toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' }),
		cuit: Number(d.cuit.replace(/\D/g, '')),
		ptoVta: d.puntoVenta,
		tipoCmp: d.tipoArca,
		nroCmp: d.numero,
		importe: d.total,
		moneda: 'PES',
		ctz: 1,
		tipoDocRec: d.documentoTipo,
		nroDocRec: Number(d.documento.replace(/\D/g, '')) || 0,
		tipoCodAut: 'E',
		codAut: Number(d.cae)
	};
	return `https://www.afip.gob.ar/fe/qr/?p=${btoa(JSON.stringify(datos))}`;
}
