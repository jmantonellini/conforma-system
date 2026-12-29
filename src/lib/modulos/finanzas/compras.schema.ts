import * as v from 'valibot';
import { MONEDAS, TIPO_CAMBIO_MINIMO } from '#lib/utils/moneda.ts';
import { CATEGORIAS_COMPRA, CONDICIONES_IVA, TIPOS_COMPROBANTE_COMPRA } from './tipos';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
const monto = v.optional(
	v.pipe(v.number(), v.minValue(0, 'Los importes no pueden ser negativos')),
	0
);

export const ProveedorRapidoSchema = v.object({
	cuit: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.transform((c) => c.replace(/\D/g, ''))
		),
		''
	),
	razon_social: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Indicá la razón social'),
		v.maxLength(150)
	),
	condicion_iva: v.picklist(CONDICIONES_IVA),
	regimen_ganancias: texto(10)
});

export const FiscalSchema = v.object({
	id: v.number(),
	condicion_iva: v.picklist(CONDICIONES_IVA),
	regimen_ganancias: texto(10),
	excluido_ganancias: v.boolean(),
	plazo_pago_dias: v.optional(
		v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(365)))
	),
	categoria_gasto: v.optional(v.nullable(v.picklist(CATEGORIAS_COMPRA))),
	cbu: texto(30),
	alias: texto(40)
});

export const ComprobanteSchema = v.object({
	proveedor_id: v.number('Elegí el proveedor'),
	tipo: v.picklist(TIPOS_COMPROBANTE_COMPRA),
	punto_venta: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(99999))),
	numero: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(99999999))),
	fecha: fechaTexto,
	fecha_vencimiento: v.optional(fechaTexto),
	moneda: v.picklist(MONEDAS),
	tipo_cambio: v.optional(v.pipe(v.number(), v.minValue(TIPO_CAMBIO_MINIMO))),
	neto_gravado: monto,
	iva_21: monto,
	iva_105: monto,
	iva_27: monto,
	no_gravado: monto,
	exento: monto,
	percepcion_iva: monto,
	percepcion_iibb: monto,
	otros_impuestos: monto,
	categoria: v.picklist(CATEGORIAS_COMPRA),
	descripcion: texto(300),
	regimen_ganancias: texto(10),
	orden_compra_id: v.optional(v.number()),
	imputaciones: v.optional(
		v.pipe(
			v.array(
				v.object({
					cuenta_id: v.number('Elegí la cuenta contable'),
					importe: v.pipe(v.number(), v.gtValue(0, 'Indicá el importe de cada cuenta contable'))
				})
			),
			v.maxLength(20)
		),
		[]
	)
});

export const EdicionSchema = v.object({ id: v.number(), ...ComprobanteSchema.entries });

export type DatosProveedorRapido = v.InferOutput<typeof ProveedorRapidoSchema>;
export type DatosFiscales = v.InferOutput<typeof FiscalSchema>;
export type DatosComprobante = v.InferOutput<typeof ComprobanteSchema>;
export type DatosEdicionComprobante = v.InferOutput<typeof EdicionSchema>;
