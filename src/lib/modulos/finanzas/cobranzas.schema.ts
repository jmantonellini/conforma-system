import * as v from 'valibot';
import { MONEDAS, TIPO_CAMBIO_MINIMO } from '#lib/utils/moneda.ts';
import { IMPUESTOS_RETENCION } from './tipos';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
const importe = v.pipe(v.number(), v.gtValue(0, 'Cada importe debe ser mayor a cero'));

const MedioSchema = v.variant('tipo', [
	v.object({
		tipo: v.picklist(['efectivo', 'transferencia', 'tarjeta']),
		importe,
		cuenta_id: v.number('Elegí la cuenta donde entra el dinero'),
		detalle: texto(120)
	}),
	v.object({
		tipo: v.literal('cheque'),
		importe,
		cheque: v.object({
			electronico: v.optional(v.boolean(), false),
			banco: v.pipe(
				v.string(),
				v.trim(),
				v.nonEmpty('Indicá el banco del cheque'),
				v.maxLength(80)
			),
			numero: v.pipe(
				v.string(),
				v.trim(),
				v.nonEmpty('Indicá el número del cheque'),
				v.maxLength(30)
			),
			librador: texto(120),
			cuit_librador: texto(13),
			fecha_emision: v.optional(fechaTexto),
			fecha_pago: fechaTexto
		})
	}),
	v.object({
		tipo: v.literal('retencion'),
		importe,
		impuesto: v.picklist(IMPUESTOS_RETENCION),
		certificado: texto(60)
	})
]);

const ImputacionSchema = v.object({ pedido_id: v.number(), importe });
const ImputacionFacturaSchema = v.object({ factura_id: v.number(), importe });

export const ReciboSchema = v.object({
	contacto_id: v.number('Elegí el cliente'),
	fecha: fechaTexto,
	moneda: v.picklist(MONEDAS),
	tipo_cambio: v.optional(
		v.pipe(v.number(), v.minValue(TIPO_CAMBIO_MINIMO, 'El tipo de cambio parece incorrecto'))
	),
	comprobante_externo: texto(40),
	observaciones: texto(500),
	medios: v.pipe(v.array(MedioSchema), v.minLength(1, 'Agregá al menos un medio de cobro')),
	imputaciones: v.optional(v.array(ImputacionSchema), []),
	facturas: v.optional(v.array(ImputacionFacturaSchema), [])
});

export const BajaSaldoSchema = v.pipe(
	v.object({
		contacto_id: v.number(),
		motivo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el motivo'), v.maxLength(200)),
		pedidos: v.array(v.number()),
		facturas: v.array(v.number())
	}),
	v.check((data) => data.pedidos.length + data.facturas.length > 0, 'Elegí qué dar de baja')
);

export const ImputarSchema = v.pipe(
	v.object({
		recibo_id: v.number(),
		imputaciones: v.optional(v.array(ImputacionSchema), []),
		facturas: v.optional(v.array(ImputacionFacturaSchema), [])
	}),
	v.check((data) => data.imputaciones.length + data.facturas.length > 0, 'Elegí qué imputar')
);

export const AnularSchema = v.object({
	recibo_id: v.number(),
	motivo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el motivo'), v.maxLength(200))
});

export type DatosRecibo = v.InferOutput<typeof ReciboSchema>;
export type DatosBajaSaldo = v.InferOutput<typeof BajaSaldoSchema>;
export type DatosImputacion = v.InferOutput<typeof ImputarSchema>;
export type DatosAnulacion = v.InferOutput<typeof AnularSchema>;
export type Imputacion = v.InferOutput<typeof ImputacionSchema>;
export type ImputacionFactura = v.InferOutput<typeof ImputacionFacturaSchema>;
