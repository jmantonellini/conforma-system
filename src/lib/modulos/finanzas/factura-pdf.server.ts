import { asc, eq } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { factura_lineas, facturas } from '#lib/server/db/schema/index.ts';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { logoEmpresa } from '#lib/server/pdf/imagenes.ts';
import { formatearCuit } from '#lib/utils/cuit.ts';
import { calcularFactura, TASA_ALICUOTA, urlQrArca } from './facturas';
import { domicilioDelPuntoVenta } from './puntos-venta.server';
import { renderizarFactura } from './pdf/factura';
import {
	CODIGO_ARCA_FACTURA,
	DOCUMENTOS_RECEPTOR,
	ETIQUETA_ALICUOTA,
	ETIQUETA_CONDICION_IVA_CLIENTE,
	ETIQUETA_CONDICION_VENTA,
	ETIQUETA_FACTURA,
	formatearFactura,
	letraFactura
} from './tipos';

const ETIQUETA_DOCUMENTO: Record<number, string> = {
	[DOCUMENTOS_RECEPTOR.CUIT]: 'CUIT',
	[DOCUMENTOS_RECEPTOR.DNI]: 'DNI',
	[DOCUMENTOS_RECEPTOR.SIN_IDENTIFICAR]: 'Documento'
};

export async function generarPdfFactura(id: number) {
	const [[factura], lineas, empresa] = await Promise.all([
		db.select().from(facturas).where(eq(facturas.id, id)),
		db
			.select()
			.from(factura_lineas)
			.where(eq(factura_lineas.factura_id, id))
			.orderBy(asc(factura_lineas.orden)),
		obtenerEmpresa()
	]);
	if (!factura) error(404, 'Factura no encontrada');
	if (!empresa?.cuit) error(400, 'Falta el CUIT de la empresa');
	const domicilioSede = await domicilioDelPuntoVenta(db, factura.punto_venta);
	const [logo, asociada] = await Promise.all([
		logoEmpresa(empresa.logo_key),
		factura.factura_asociada_id
			? db
					.select({
						tipo: facturas.tipo,
						punto_venta: facturas.punto_venta,
						numero: facturas.numero
					})
					.from(facturas)
					.where(eq(facturas.id, factura.factura_asociada_id))
					.then(([fila]) => fila)
			: undefined
	]);

	const letra = letraFactura(factura.tipo);
	const totales = calcularFactura(lineas, factura.precios_con_iva);
	const conIva = (i: number) =>
		totales.lineas[i].importe + (factura.precios_con_iva ? 0 : totales.lineas[i].iva);
	const detalle: [string, number][] =
		letra === 'A'
			? [
					['Importe neto gravado', totales.neto_gravado],
					...totales.alicuotas
						.filter((a) => a.iva > 0)
						.map((a) => [ETIQUETA_ALICUOTA[a.alicuota], a.iva] as [string, number]),
					...(totales.no_gravado
						? [['Importe no gravado', totales.no_gravado] as [string, number]]
						: []),
					...(totales.exento ? [['Importe exento', totales.exento] as [string, number]] : [])
				]
			: [['Subtotal', totales.total]];
	const documento =
		factura.receptor_documento_tipo === DOCUMENTOS_RECEPTOR.CUIT
			? formatearCuit(factura.receptor_documento)
			: factura.receptor_documento === '0'
				? 'Sin identificar'
				: factura.receptor_documento;
	const fechaPeriodo = (valor: Date | null) => valor ?? factura.fecha;

	const pdf = await renderizarFactura({
		titulo: ETIQUETA_FACTURA[factura.tipo].replace(/ [AB]$/, ''),
		letra,
		codigoArca: CODIGO_ARCA_FACTURA[factura.tipo],
		puntoVenta: factura.punto_venta,
		numero: factura.numero,
		fecha: factura.fecha,
		conPeriodo: factura.concepto !== 1,
		servicioDesde: fechaPeriodo(factura.fecha_servicio_desde),
		servicioHasta: fechaPeriodo(factura.fecha_servicio_hasta),
		vencimientoPago: fechaPeriodo(factura.fecha_vencimiento_pago),
		empresa: {
			razonSocial: empresa.razon_social,
			cuit: formatearCuit(empresa.cuit),
			direccion: domicilioSede ?? empresa.direccion,
			ingresosBrutos: empresa.ingresos_brutos,
			inicioActividades: empresa.inicio_actividades,
			logo
		},
		cliente: {
			razonSocial: factura.receptor_razon_social,
			documento,
			etiquetaDocumento: ETIQUETA_DOCUMENTO[factura.receptor_documento_tipo] ?? 'Documento',
			condicionIva: ETIQUETA_CONDICION_IVA_CLIENTE[factura.receptor_condicion_iva],
			domicilio: factura.receptor_domicilio,
			condicionVenta: ETIQUETA_CONDICION_VENTA[factura.condicion_venta]
		},
		asociada: asociada
			? formatearFactura(asociada.tipo, asociada.punto_venta, asociada.numero)
			: null,
		lineas: lineas.map((l, i) => {
			const tasa = TASA_ALICUOTA[l.alicuota];
			const neto = factura.precios_con_iva ? l.precio_unitario / (1 + tasa) : l.precio_unitario;
			const bruto = factura.precios_con_iva ? l.precio_unitario : l.precio_unitario * (1 + tasa);
			return {
				descripcion: l.descripcion,
				cantidad: l.cantidad,
				precio: letra === 'A' ? neto : bruto,
				alicuota: ['exento', 'no_gravado'].includes(l.alicuota)
					? ETIQUETA_ALICUOTA[l.alicuota]
					: `${l.alicuota.replace('.', ',')}%`,
				subtotal: totales.lineas[i].neto,
				subtotalConIva: conIva(i)
			};
		}),
		totales: detalle,
		total: factura.total,
		ivaContenido: letra === 'B' ? totales.iva : null,
		observaciones: factura.observaciones,
		cae: factura.estado === 'autorizada' ? factura.cae : null,
		caeVencimiento: factura.cae_vencimiento,
		qr:
			factura.estado === 'autorizada' && !factura.simulada && factura.numero && factura.cae
				? urlQrArca({
						fecha: factura.fecha,
						cuit: empresa.cuit,
						puntoVenta: factura.punto_venta,
						tipoArca: CODIGO_ARCA_FACTURA[factura.tipo],
						numero: factura.numero,
						total: factura.total,
						documentoTipo: factura.receptor_documento_tipo,
						documento: factura.receptor_documento,
						cae: factura.cae
					})
				: null,
		simulada: factura.simulada
	});

	const nombre = `${formatearFactura(factura.tipo, factura.punto_venta, factura.numero)
		.replace(/\s+/g, '-')
		.replace(/[^\w-]/g, '')}.pdf`;
	return { pdf, nombre };
}
