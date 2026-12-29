import * as v from 'valibot';
import { MONEDAS } from '#lib/utils/moneda.ts';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
const importe = v.pipe(v.number(), v.gtValue(0, 'Cada importe debe ser mayor a cero'));

const MedioSchema = v.variant('tipo', [
	v.object({
		tipo: v.picklist(['efectivo', 'transferencia']),
		importe,
		cuenta_id: v.number('Elegí de qué cuenta sale el dinero'),
		detalle: texto(120)
	}),
	v.object({ tipo: v.literal('cheque_tercero'), cheque_id: v.number() }),
	v.object({
		tipo: v.literal('cheque_propio'),
		importe,
		cuenta_id: v.number('Elegí la cuenta del cheque'),
		numero: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Indicá el número del cheque'),
			v.maxLength(30)
		),
		fecha_pago: fechaTexto,
		electronico: v.optional(v.boolean(), false)
	})
]);

export const ImputacionSchema = v.object({ comprobante_id: v.number(), importe });

export type Imputacion = v.InferOutput<typeof ImputacionSchema>;

export const PreviewSchema = v.object({
	proveedor_id: v.number(),
	fecha: fechaTexto,
	imputaciones: v.array(ImputacionSchema)
});

export const OrdenSchema = v.object({
	proveedor_id: v.number('Elegí el proveedor'),
	fecha: fechaTexto,
	moneda: v.picklist(MONEDAS),
	imputaciones: v.optional(v.array(ImputacionSchema), []),
	medios: v.optional(v.array(MedioSchema), []),
	retener: v.optional(v.boolean(), true),
	observaciones: texto(500)
});

export const AnularSchema = v.object({
	orden_id: v.number(),
	motivo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el motivo'), v.maxLength(200))
});

export const DatosChequeSchema = v.object({
	cheque_id: v.number(),
	numero: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el número del cheque'), v.maxLength(30)),
	fecha_pago: fechaTexto,
	electronico: v.boolean()
});

export type DatosOrdenPago = v.InferOutput<typeof OrdenSchema>;
export type DatosAnulacionOrden = v.InferOutput<typeof AnularSchema>;
export type DatosChequePropio = v.InferOutput<typeof DatosChequeSchema>;
