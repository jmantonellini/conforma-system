import * as v from 'valibot';

export const PlantillaInsumosSchema = v.object({
	id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
	nombre: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Poné un nombre a la plantilla'),
		v.maxLength(120, 'El nombre no puede superar los 120 caracteres')
	),
	descripcion: v.optional(v.pipe(v.string(), v.trim())),
	items: v.pipe(
		v.array(
			v.object({
				insumo_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
				cantidad: v.pipe(v.number(), v.minValue(0.0001, 'La cantidad tiene que ser mayor a cero'))
			})
		),
		v.minLength(1, 'Agregá al menos un insumo'),
		v.maxLength(200, 'La plantilla no puede superar los 200 insumos'),
		v.check(
			(items) => new Set(items.map((item) => item.insumo_id)).size === items.length,
			'No repitas el mismo insumo en la plantilla'
		)
	)
});
