import { error } from '@sveltejs/kit';
import * as XLSX from 'xlsx';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import {
	lineaSicore,
	lineasCompras,
	lineasVentas,
	SALTO
} from '#lib/modulos/finanzas/impuestos.ts';
import { datosPeriodo } from '#lib/modulos/finanzas/impuestos.server.ts';
import {
	ETIQUETA_COMPROBANTE,
	ETIQUETA_FACTURA,
	ETIQUETA_IMPUESTO,
	formatearCertificado,
	formatearComprobante,
	formatearFactura,
	formatearOrdenPago,
	formatearRecibo
} from '#lib/modulos/finanzas/tipos.ts';
import { fechaInput } from '#lib/utils/fechas.ts';

const txt = (lineas: string[], nombre: string) =>
	new Response(lineas.length ? lineas.join(SALTO) + SALTO : '', {
		headers: {
			'Content-Type': 'text/plain; charset=us-ascii',
			'Content-Disposition': `attachment; filename="${nombre}"`
		}
	});

export async function GET({ params }) {
	await requirePermission('finanzas', 'view');
	const datos = await datosPeriodo(params.periodo);
	const sufijo = params.periodo.replace('-', '');

	switch (params.archivo) {
		case 'ventas-comprobantes':
			return txt(
				lineasVentas(datos.ventas).comprobantes,
				`LIBRO_IVA_DIGITAL_VENTAS_CBTE_${sufijo}.txt`
			);
		case 'ventas-alicuotas':
			return txt(
				lineasVentas(datos.ventas).alicuotas,
				`LIBRO_IVA_DIGITAL_VENTAS_ALICUOTAS_${sufijo}.txt`
			);
		case 'compras-comprobantes':
			return txt(
				lineasCompras(datos.compras).comprobantes,
				`LIBRO_IVA_DIGITAL_COMPRAS_CBTE_${sufijo}.txt`
			);
		case 'compras-alicuotas':
			return txt(
				lineasCompras(datos.compras).alicuotas,
				`LIBRO_IVA_DIGITAL_COMPRAS_ALICUOTAS_${sufijo}.txt`
			);
		case 'sicore':
			return txt(datos.practicadas.map(lineaSicore), `SICORE_RETENCIONES_${sufijo}.txt`);
		case 'excel':
			return excel(datos, params.periodo);
	}
	error(404, 'Archivo no encontrado');
}

function excel(datos: Awaited<ReturnType<typeof datosPeriodo>>, periodo: string) {
	const p = datos.posicion;
	const libro = XLSX.utils.book_new();
	const hoja = (nombre: string, filas: unknown[][]) =>
		XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), nombre);

	hoja('Posición IVA', [
		['Período', periodo],
		[],
		['Ventas netas', p.ventas_neto],
		['Débito fiscal', p.debito],
		['Compras netas', p.compras_neto],
		['Crédito fiscal', p.credito],
		['Percepciones de IVA sufridas', p.percepciones],
		['Retenciones de IVA sufridas', p.retenciones],
		['Saldo', p.saldo],
		[],
		['Retenciones de Ganancias practicadas', p.retenido_ganancias],
		['Percepciones de Ingresos Brutos sufridas', p.percepciones_iibb]
	]);
	hoja('IVA Ventas', [
		[
			'Fecha',
			'Comprobante',
			'Cliente',
			'CUIT/Documento',
			'Neto gravado',
			'IVA',
			'No gravado',
			'Exento',
			'Total'
		],
		...datos.ventas.map((v) => {
			const s = v.tipo.startsWith('NC') ? -1 : 1;
			return [
				fechaInput(v.fecha),
				`${ETIQUETA_FACTURA[v.tipo]} ${formatearFactura(v.tipo, v.punto_venta, v.numero).split(' ')[1]}`,
				v.nombre,
				v.documento,
				s * v.neto,
				s * v.iva,
				s * v.no_gravado,
				s * v.exento,
				s * v.total
			];
		})
	]);
	hoja('IVA Compras', [
		[
			'Fecha',
			'Comprobante',
			'Proveedor',
			'CUIT',
			'Moneda',
			'Tipo de cambio',
			'Neto gravado',
			'IVA 21%',
			'IVA 10,5%',
			'IVA 27%',
			'No gravado',
			'Exento',
			'Percepción IVA',
			'Percepción IIBB',
			'Otros impuestos',
			'Total',
			'Crédito fiscal'
		],
		...datos.compras.map((c) => [
			fechaInput(c.fecha),
			`${ETIQUETA_COMPROBANTE[c.tipo]} ${formatearComprobante(c.tipo, c.punto_venta, c.numero).split(' ')[1]}`,
			c.nombre,
			c.cuit,
			c.moneda,
			c.tipo_cambio,
			c.signo * c.neto_gravado,
			c.signo * c.iva_21,
			c.signo * c.iva_105,
			c.signo * c.iva_27,
			c.signo * c.no_gravado,
			c.signo * c.exento,
			c.signo * c.percepcion_iva,
			c.signo * c.percepcion_iibb,
			c.signo * c.otros_impuestos,
			c.signo * c.total,
			c.signo * c.credito
		])
	]);
	hoja('Retenciones practicadas', [
		['Fecha', 'Orden de pago', 'Certificado', 'Proveedor', 'CUIT', 'Régimen', 'Base', 'Retención'],
		...datos.practicadas.map((r) => [
			fechaInput(r.fecha),
			formatearOrdenPago(r.orden_pago),
			r.certificado ? formatearCertificado(r.certificado) : '',
			r.proveedor,
			r.cuit,
			r.regimen,
			r.base,
			r.importe
		])
	]);
	hoja('Retenciones sufridas', [
		['Fecha', 'Recibo', 'Agente de retención', 'CUIT', 'Impuesto', 'Certificado', 'Importe'],
		...datos.sufridas.map((r) => [
			fechaInput(r.fecha),
			formatearRecibo(r.recibo),
			r.agente,
			r.cuit,
			r.impuesto ? ETIQUETA_IMPUESTO[r.impuesto] : '',
			r.certificado,
			r.importe
		])
	]);

	return new Response(XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }), {
		headers: {
			'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			'Content-Disposition': `attachment; filename="impuestos-${periodo}.xlsx"`
		}
	});
}
