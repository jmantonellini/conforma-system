import { error } from '@sveltejs/kit';
import { and, asc, eq, gte, inArray, lt, ne } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	comprobantes_compra,
	contactos,
	factura_lineas,
	facturas,
	orden_pago_medios,
	ordenes_pago,
	proveedores,
	recibo_medios,
	recibos
} from '#lib/server/db/schema/index.ts';
import { facturacionSimulada } from '#lib/server/integraciones/arca-facturacion.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { calcularFactura, esGravada } from './facturas';
import {
	alicuotasCompra,
	creditoFiscal,
	type CompraLibro,
	type RetencionPracticada,
	type VentaLibro
} from './impuestos';
import { claseFactura, esNotaCredito, type ImpuestoRetencion } from './tipos';

export const PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;

export function rangoPeriodo(periodo: string) {
	if (!PERIODO.test(periodo)) error(400, 'Período inválido');
	const [anio, mes] = periodo.split('-').map(Number);
	const siguiente = mes === 12 ? `${anio + 1}-01` : `${anio}-${String(mes + 1).padStart(2, '0')}`;
	return {
		desde: new Date(`${periodo}-01T00:00:00-03:00`),
		hasta: new Date(`${siguiente}-01T00:00:00-03:00`)
	};
}

export type VentaPeriodo = VentaLibro & {
	id: number;
	neto: number;
	iva: number;
	simulada: boolean;
};
export type CompraPeriodo = CompraLibro & { id: number; credito: number; signo: 1 | -1 };
export type RetencionPracticadaPeriodo = RetencionPracticada & {
	orden_pago_id: number;
	proveedor: string;
	certificado: number | null;
};
export type RetencionSufrida = {
	recibo_id: number;
	recibo: number;
	fecha: Date;
	agente: string;
	cuit: string | null;
	impuesto: ImpuestoRetencion | null;
	certificado: string | null;
	importe: number;
};

async function ventasDe(desde: Date, hasta: Date): Promise<VentaPeriodo[]> {
	const filas = await db
		.select()
		.from(facturas)
		.where(
			and(
				eq(facturas.estado, 'autorizada'),
				ne(facturas.tipo, 'DI'),
				gte(facturas.fecha, desde),
				lt(facturas.fecha, hasta),
				facturacionSimulada() ? undefined : eq(facturas.simulada, false)
			)
		)
		.orderBy(asc(facturas.fecha), asc(facturas.tipo), asc(facturas.numero));
	if (!filas.length) return [];
	const lineas = await db
		.select()
		.from(factura_lineas)
		.where(
			inArray(
				factura_lineas.factura_id,
				filas.map((f) => f.id)
			)
		);
	return filas.map((f) => {
		const totales = calcularFactura(
			lineas.filter((l) => l.factura_id === f.id),
			f.precios_con_iva
		);
		return {
			id: f.id,
			fecha: f.fecha,
			tipo: f.tipo,
			punto_venta: f.punto_venta,
			numero: f.numero ?? 0,
			documento_tipo: f.receptor_documento_tipo,
			documento: f.receptor_documento,
			nombre: f.receptor_razon_social,
			total: f.total,
			no_gravado: f.no_gravado,
			exento: f.exento,
			vencimiento: f.concepto === 1 ? null : f.fecha_vencimiento_pago,
			alicuotas: totales.alicuotas.filter((a) => esGravada(a.alicuota)),
			neto: f.neto_gravado,
			iva: f.iva,
			simulada: f.simulada
		};
	});
}

async function comprasDe(desde: Date, hasta: Date): Promise<CompraPeriodo[]> {
	const filas = await db
		.select({
			id: comprobantes_compra.id,
			fecha: comprobantes_compra.fecha,
			tipo: comprobantes_compra.tipo,
			punto_venta: comprobantes_compra.punto_venta,
			numero: comprobantes_compra.numero,
			cuit: contactos.cuit,
			nombre: contactos.razon_social,
			total: comprobantes_compra.total,
			neto_gravado: comprobantes_compra.neto_gravado,
			iva_21: comprobantes_compra.iva_21,
			iva_105: comprobantes_compra.iva_105,
			iva_27: comprobantes_compra.iva_27,
			no_gravado: comprobantes_compra.no_gravado,
			exento: comprobantes_compra.exento,
			percepcion_iva: comprobantes_compra.percepcion_iva,
			percepcion_iibb: comprobantes_compra.percepcion_iibb,
			otros_impuestos: comprobantes_compra.otros_impuestos,
			moneda: comprobantes_compra.moneda,
			tipo_cambio: comprobantes_compra.tipo_cambio
		})
		.from(comprobantes_compra)
		.innerJoin(proveedores, eq(proveedores.id, comprobantes_compra.proveedor_id))
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(
			and(
				eq(comprobantes_compra.anulado, false),
				eq(comprobantes_compra.saldo_inicial, false),
				gte(comprobantes_compra.fecha, desde),
				lt(comprobantes_compra.fecha, hasta)
			)
		)
		.orderBy(asc(comprobantes_compra.fecha), asc(comprobantes_compra.id));
	return filas.map((f) => {
		const compra: CompraLibro = {
			...f,
			cuit: f.cuit ?? '',
			moneda: f.moneda === 'USD' ? 'USD' : 'ARS'
		};
		return {
			...compra,
			id: f.id,
			credito: creditoFiscal(compra),
			signo: esNotaCredito(f.tipo) ? -1 : 1
		};
	});
}

async function retencionesPracticadasDe(
	desde: Date,
	hasta: Date
): Promise<RetencionPracticadaPeriodo[]> {
	const filas = await db
		.select({
			orden_pago_id: ordenes_pago.id,
			orden_pago: ordenes_pago.numero,
			fecha: ordenes_pago.fecha,
			total_orden: ordenes_pago.total,
			regimen: orden_pago_medios.regimen,
			base: orden_pago_medios.base_imponible,
			importe: orden_pago_medios.importe,
			certificado: orden_pago_medios.certificado,
			condicion: proveedores.condicion_iva,
			proveedor: contactos.razon_social,
			cuit: contactos.cuit
		})
		.from(orden_pago_medios)
		.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_medios.orden_pago_id))
		.innerJoin(proveedores, eq(proveedores.id, ordenes_pago.proveedor_id))
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(
			and(
				eq(orden_pago_medios.tipo, 'retencion'),
				eq(ordenes_pago.anulado, false),
				gte(ordenes_pago.fecha, desde),
				lt(ordenes_pago.fecha, hasta)
			)
		)
		.orderBy(asc(ordenes_pago.fecha), asc(ordenes_pago.numero));
	return filas.map((f) => ({
		...f,
		regimen: f.regimen ?? '',
		base: f.base ?? 0,
		inscripto: f.condicion !== 'no_inscripto',
		cuit: f.cuit ?? ''
	}));
}

async function retencionesSufridasDe(desde: Date, hasta: Date): Promise<RetencionSufrida[]> {
	return db
		.select({
			recibo_id: recibos.id,
			recibo: recibos.numero,
			fecha: recibos.fecha,
			agente: contactos.razon_social,
			cuit: contactos.cuit,
			impuesto: recibo_medios.impuesto,
			certificado: recibo_medios.certificado,
			importe: recibo_medios.importe
		})
		.from(recibo_medios)
		.innerJoin(recibos, eq(recibos.id, recibo_medios.recibo_id))
		.innerJoin(contactos, eq(contactos.id, recibos.contacto_id))
		.where(
			and(
				eq(recibo_medios.tipo, 'retencion'),
				eq(recibos.anulado, false),
				gte(recibos.fecha, desde),
				lt(recibos.fecha, hasta)
			)
		)
		.orderBy(asc(recibos.fecha), asc(recibos.numero));
}

const sumar = <T>(filas: T[], valor: (fila: T) => number) =>
	redondearPrecio(filas.reduce((s, f) => s + valor(f), 0));

export async function datosPeriodo(periodo: string) {
	const { desde, hasta } = rangoPeriodo(periodo);
	const [ventas, compras, practicadas, sufridas] = await Promise.all([
		ventasDe(desde, hasta),
		comprasDe(desde, hasta),
		retencionesPracticadasDe(desde, hasta),
		retencionesSufridasDe(desde, hasta)
	]);
	const signoVenta = (v: VentaPeriodo) => (claseFactura(v.tipo) === 'credito' ? -1 : 1);
	const enPesos = (c: CompraPeriodo, valor: number) =>
		c.signo * valor * (c.moneda === 'USD' ? (c.tipo_cambio ?? 1) : 1);

	const debito = sumar(ventas, (v) => signoVenta(v) * v.iva);
	const credito = sumar(compras, (c) => enPesos(c, c.credito));
	const percepciones = sumar(compras, (c) => enPesos(c, c.percepcion_iva));
	const retenciones = sumar(
		sufridas.filter((r) => r.impuesto === 'iva'),
		(r) => r.importe
	);
	return {
		periodo,
		ventas,
		compras,
		practicadas,
		sufridas,
		posicion: {
			ventas_neto: sumar(ventas, (v) => signoVenta(v) * v.neto),
			debito,
			compras_neto: sumar(compras, (c) =>
				enPesos(
					c,
					alicuotasCompra(c).reduce((s, a) => s + a.base, 0)
				)
			),
			credito,
			percepciones,
			retenciones,
			saldo: redondearPrecio(debito - credito - percepciones - retenciones),
			retenido_ganancias: sumar(practicadas, (r) => r.importe),
			percepciones_iibb: sumar(compras, (c) => enPesos(c, c.percepcion_iibb))
		}
	};
}
