import { redondearPrecio } from '#lib/utils/precios.ts';
import { ID_ARCA_ALICUOTA, TASA_ALICUOTA, fechaArca } from './facturas';
import {
	CODIGO_ARCA_FACTURA,
	discriminaIva,
	type Alicuota,
	type TipoComprobanteCompra,
	type TipoFactura
} from './tipos';

export const CODIGO_ARCA_COMPRA: Record<TipoComprobanteCompra, number> = {
	FA: 1,
	NDA: 2,
	NCA: 3,
	FB: 6,
	NDB: 7,
	NCB: 8,
	FC: 11,
	NDC: 12,
	NCC: 13,
	FM: 51,
	TK: 83,
	OTRO: 99
};

export type AlicuotaLibro = { alicuota: Alicuota; base: number; iva: number };

export type VentaLibro = {
	fecha: Date;
	tipo: TipoFactura;
	punto_venta: number;
	numero: number;
	documento_tipo: number;
	documento: string;
	nombre: string;
	total: number;
	no_gravado: number;
	exento: number;
	vencimiento: Date | null;
	alicuotas: AlicuotaLibro[];
};

export type CompraLibro = {
	fecha: Date;
	tipo: TipoComprobanteCompra;
	punto_venta: number | null;
	numero: number | null;
	cuit: string;
	nombre: string;
	total: number;
	neto_gravado: number;
	iva_21: number;
	iva_105: number;
	iva_27: number;
	no_gravado: number;
	exento: number;
	percepcion_iva: number;
	percepcion_iibb: number;
	otros_impuestos: number;
	moneda: 'ARS' | 'USD';
	tipo_cambio: number | null;
};

export type RetencionPracticada = {
	fecha: Date;
	orden_pago: number;
	total_orden: number;
	regimen: string;
	base: number;
	importe: number;
	inscripto: boolean;
	cuit: string;
};

export const SALTO = '\r\n';

export function numero(valor: number, ancho: number, decimales = 2) {
	const entero = Math.round(Math.abs(valor) * 10 ** decimales);
	return String(entero).padStart(ancho, '0').slice(-ancho);
}

export function texto(valor: string, ancho: number) {
	return valor
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/[^\x20-\x7e]/g, ' ')
		.slice(0, ancho)
		.padEnd(ancho, ' ');
}

const digitos = (valor: string) => valor.replace(/\D/g, '');
const codigoAlicuota = (alicuota: Alicuota) =>
	String(ID_ARCA_ALICUOTA[alicuota] ?? 3).padStart(4, '0');

function codigoOperacion(alicuotas: AlicuotaLibro[], exento: number, noGravado: number) {
	if (alicuotas.some((a) => a.base > 0 && TASA_ALICUOTA[a.alicuota] > 0)) return '0';
	if (exento > 0) return 'E';
	if (noGravado > 0) return 'N';
	return '0';
}

const sinAlicuotas: AlicuotaLibro[] = [{ alicuota: '0', base: 0, iva: 0 }];

export function lineasVentas(ventas: VentaLibro[]) {
	const comprobantes: string[] = [];
	const alicuotas: string[] = [];
	for (const v of ventas) {
		const tipo = numero(CODIGO_ARCA_FACTURA[v.tipo], 3, 0);
		const pv = numero(v.punto_venta, 5, 0);
		const nro = numero(v.numero, 20, 0);
		const propias = v.alicuotas.length ? v.alicuotas : sinAlicuotas;
		comprobantes.push(
			[
				fechaArca(v.fecha),
				tipo,
				pv,
				nro,
				nro,
				numero(v.documento_tipo, 2, 0),
				digitos(v.documento).padStart(20, '0').slice(-20),
				texto(v.nombre, 30),
				numero(v.total, 15),
				numero(v.no_gravado, 15),
				numero(0, 15),
				numero(v.exento, 15),
				numero(0, 15),
				numero(0, 15),
				numero(0, 15),
				numero(0, 15),
				'PES',
				numero(1, 10, 6),
				String(propias.length),
				codigoOperacion(v.alicuotas, v.exento, v.no_gravado),
				numero(0, 15),
				v.vencimiento ? fechaArca(v.vencimiento) : '00000000'
			].join('')
		);
		for (const a of propias)
			alicuotas.push(
				[tipo, pv, nro, numero(a.base, 15), codigoAlicuota(a.alicuota), numero(a.iva, 15)].join('')
			);
	}
	return { comprobantes, alicuotas };
}

export function alicuotasCompra(c: CompraLibro): AlicuotaLibro[] {
	if (!discriminaIva(c.tipo)) return [];
	const conIva = (
		[
			['21', c.iva_21],
			['10.5', c.iva_105],
			['27', c.iva_27]
		] as const
	).filter(([, iva]) => iva > 0);
	if (!conIva.length)
		return c.neto_gravado > 0 ? [{ alicuota: '0', base: c.neto_gravado, iva: 0 }] : [];
	if (conIva.length === 1)
		return [{ alicuota: conIva[0][0], base: c.neto_gravado, iva: conIva[0][1] }];
	const filas = conIva.map(([alicuota, iva]) => ({
		alicuota: alicuota as Alicuota,
		base: redondearPrecio(iva / TASA_ALICUOTA[alicuota]),
		iva
	}));
	const mayor = filas.reduce((m, f) => (f.base > m.base ? f : m));
	mayor.base = redondearPrecio(mayor.base + c.neto_gravado - filas.reduce((s, f) => s + f.base, 0));
	return filas;
}

export const creditoFiscal = (c: CompraLibro) =>
	discriminaIva(c.tipo) ? redondearPrecio(c.iva_21 + c.iva_105 + c.iva_27) : 0;

export function lineasCompras(compras: CompraLibro[]) {
	const comprobantes: string[] = [];
	const alicuotas: string[] = [];
	for (const c of compras) {
		const tipo = numero(CODIGO_ARCA_COMPRA[c.tipo], 3, 0);
		const pv = numero(c.punto_venta ?? 0, 5, 0);
		const nro = numero(c.numero ?? 0, 20, 0);
		const cuit = digitos(c.cuit).padStart(20, '0').slice(-20);
		const propias = alicuotasCompra(c);
		comprobantes.push(
			[
				fechaArca(c.fecha),
				tipo,
				pv,
				nro,
				texto('', 16),
				'80',
				cuit,
				texto(c.nombre, 30),
				numero(c.total, 15),
				numero(c.no_gravado, 15),
				numero(c.exento, 15),
				numero(c.percepcion_iva, 15),
				numero(0, 15),
				numero(c.percepcion_iibb, 15),
				numero(0, 15),
				numero(0, 15),
				c.moneda === 'USD' ? 'DOL' : 'PES',
				numero(c.moneda === 'USD' ? (c.tipo_cambio ?? 1) : 1, 10, 6),
				String(propias.length),
				codigoOperacion(propias, c.exento, c.no_gravado),
				numero(creditoFiscal(c), 15),
				numero(c.otros_impuestos, 15),
				numero(0, 11, 0),
				texto('', 30),
				numero(0, 15)
			].join('')
		);
		for (const a of propias)
			alicuotas.push(
				[
					tipo,
					pv,
					nro,
					'80',
					cuit,
					numero(a.base, 15),
					codigoAlicuota(a.alicuota),
					numero(a.iva, 15)
				].join('')
			);
	}
	return { comprobantes, alicuotas };
}

const fechaSicore = (fecha: Date) =>
	fecha.toLocaleDateString('es-AR', {
		timeZone: 'America/Argentina/Buenos_Aires',
		day: '2-digit',
		month: '2-digit',
		year: 'numeric'
	});

const importeSicore = (valor: number, ancho: number) =>
	Math.abs(valor).toFixed(2).replace('.', ',').padStart(ancho, '0');

export function lineaSicore(r: RetencionPracticada) {
	return [
		'06',
		fechaSicore(r.fecha),
		String(r.orden_pago).padStart(16, '0'),
		importeSicore(r.total_orden, 16),
		'0217',
		digitos(r.regimen).padStart(3, '0').slice(-3),
		'1',
		importeSicore(r.base, 14),
		fechaSicore(r.fecha),
		r.inscripto ? '01' : '02',
		'0',
		importeSicore(r.importe, 14),
		'000000',
		texto('', 10),
		'80',
		texto(digitos(r.cuit), 20),
		'0'.repeat(14)
	].join('');
}
