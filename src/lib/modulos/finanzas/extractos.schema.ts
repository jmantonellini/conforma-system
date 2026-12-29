import * as v from 'valibot';

const TIPOS_NUEVOS = ['ingreso', 'egreso', 'gasto_bancario', 'ajuste'] as const;

const LineaSchema = v.object({
	referencia: v.pipe(v.string(), v.minLength(1), v.maxLength(300)),
	fecha: v.pipe(v.string(), v.isoDate()),
	descripcion: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(300)),
	importe: v.pipe(
		v.number(),
		v.finite(),
		v.check((n) => n !== 0, 'Importe en cero')
	),
	accion: v.picklist(['conciliar', 'crear']),
	movimiento_id: v.optional(v.number()),
	tipo: v.optional(v.picklist(TIPOS_NUEVOS))
});

export const AplicarSchema = v.object({
	cuenta_id: v.number(),
	lineas: v.pipe(v.array(LineaSchema), v.minLength(1), v.maxLength(5000))
});

export type DatosExtracto = v.InferOutput<typeof AplicarSchema>;
