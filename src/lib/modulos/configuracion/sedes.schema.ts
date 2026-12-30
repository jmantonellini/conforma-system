import * as v from 'valibot';

export const SedeSchema = v.object({
	id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
	nombre: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá un nombre'), v.maxLength(80)),
	direccion: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.maxLength(200),
			v.transform((valor) => valor || null)
		),
		''
	),
	punto_venta: v.optional(
		v.nullable(
			v.pipe(
				v.number('Ingresá el número del punto de venta'),
				v.integer('El punto de venta es un número entero'),
				v.minValue(1, 'El punto de venta va del 1 al 99998'),
				v.maxValue(99998, 'El punto de venta va del 1 al 99998')
			)
		),
		null
	),
	activo: v.optional(v.boolean(), true)
});

export type DatosSede = v.InferOutput<typeof SedeSchema>;
