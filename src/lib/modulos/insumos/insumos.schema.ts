import * as v from 'valibot';

export const InsumoSchema = v.object({
	codigo: v.pipe(v.string(), v.nonEmpty('Código requerido')),
	nombre: v.pipe(v.string(), v.nonEmpty('Nombre requerido')),
	tipo: v.pipe(v.string(), v.nonEmpty('Tipo requerido')),
	unidad: v.pipe(v.string(), v.nonEmpty('Unidad requerida')),
	costo_unitario: v.optional(v.pipe(v.number(), v.toMinValue(0)), 0),
	flete_porcentaje: v.optional(v.pipe(v.number(), v.toMinValue(0)), 0),
	observaciones: v.optional(v.string()),
	categoria_id: v.optional(v.pipe(v.string(), v.transform(Number), v.number())),
	proveedor_id: v.optional(v.pipe(v.string(), v.transform(Number), v.number()))
});

export const InsumoSchemaUpdate = v.object({
	...v.omit(InsumoSchema, ['proveedor_id']).entries,
	id: v.string()
});

export const ImportarInsumosSchema = v.pipe(
	v.array(
		v.object({
			codigo: v.pipe(v.string(), v.nonEmpty('Código requerido')),
			nombre: v.pipe(v.string(), v.nonEmpty('Descripción requerida')),
			tipo: v.pipe(v.string(), v.nonEmpty('Tipo requerido')),
			unidad: v.pipe(v.string(), v.nonEmpty('Unidad requerida')),
			costo_unitario: v.pipe(v.number(), v.toMinValue(0)),
			flete_porcentaje: v.optional(v.pipe(v.number(), v.toMinValue(0)), 0),
			observaciones: v.optional(v.string()),
			categoria_id: v.optional(v.number()),
			proveedor_id: v.optional(v.number()),
			categoria: v.optional(v.string()),
			proveedor: v.optional(v.string()),
			activo: v.optional(v.boolean(), true)
		})
	),
	v.maxLength(1000, 'El archivo no puede superar 1000 filas')
);
