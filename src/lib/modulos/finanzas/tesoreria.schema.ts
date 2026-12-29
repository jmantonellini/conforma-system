import * as v from 'valibot';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { MOVIMIENTOS_MANUALES, TIPOS_CUENTA } from './tipos';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
const importePositivo = v.pipe(v.number(), v.gtValue(0, 'El importe debe ser mayor a cero'));

export const CuentaSchema = v.object({
	id: v.optional(v.number()),
	nombre: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá un nombre'), v.maxLength(80)),
	tipo: v.picklist(TIPOS_CUENTA),
	moneda: v.picklist(MONEDAS),
	banco: texto(80),
	numero: texto(40),
	cbu: texto(30),
	alias: texto(40),
	activa: v.optional(v.boolean(), true),
	cuenta_contable_id: v.optional(v.nullable(v.number())),
	saldo_inicial: v.optional(v.number(), 0),
	fecha_saldo: v.optional(fechaTexto)
});

export const MovimientoManualSchema = v.object({
	cuenta_id: v.number(),
	tipo: v.picklist(MOVIMIENTOS_MANUALES),
	sentido: v.optional(v.picklist(['entrada', 'salida']), 'salida'),
	fecha: fechaTexto,
	importe: importePositivo,
	descripcion: v.pipe(v.string(), v.trim(), v.nonEmpty('Agregá una descripción'), v.maxLength(200)),
	cuenta_contable_id: v.optional(v.number()),
	cheque: v.optional(
		v.object({
			numero: v.pipe(
				v.string(),
				v.trim(),
				v.nonEmpty('Indicá el número del cheque'),
				v.maxLength(30)
			),
			fecha_pago: fechaTexto,
			electronico: v.optional(v.boolean(), false)
		})
	)
});

export const TransferenciaSchema = v.object({
	origen_id: v.number(),
	destino_id: v.number(),
	fecha: fechaTexto,
	importe: importePositivo,
	importe_destino: v.optional(importePositivo),
	descripcion: texto(200)
});

export const ConciliarSchema = v.object({
	ids: v.pipe(v.array(v.number()), v.minLength(1)),
	conciliado: v.boolean(),
	fecha: v.optional(fechaTexto)
});

export const DepositoSchema = v.object({
	cheque_id: v.number(),
	cuenta_id: v.number(),
	fecha: fechaTexto
});

export const VentaSchema = v.object({
	cheque_id: v.number(),
	cuenta_id: v.number(),
	fecha: fechaTexto,
	acreditado: importePositivo,
	entidad: texto(80)
});

export const RechazoSchema = v.object({
	cheque_id: v.number(),
	fecha: fechaTexto,
	motivo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el motivo del rechazo'), v.maxLength(200))
});

export type DatosCuenta = v.InferOutput<typeof CuentaSchema>;
export type DatosMovimiento = v.InferOutput<typeof MovimientoManualSchema>;
export type DatosTransferencia = v.InferOutput<typeof TransferenciaSchema>;
export type DatosConciliacion = v.InferOutput<typeof ConciliarSchema>;
export type DatosDeposito = v.InferOutput<typeof DepositoSchema>;
export type DatosVenta = v.InferOutput<typeof VentaSchema>;
export type DatosRechazo = v.InferOutput<typeof RechazoSchema>;
