import * as v from 'valibot';

export const LARGO_MARCA_VARIANTE = 60;

const textoCorto = v.pipe(
	v.string(),
	v.trim(),
	v.maxLength(
		LARGO_MARCA_VARIANTE,
		`Marca y variante tienen hasta ${LARGO_MARCA_VARIANTE} caracteres`
	),
	v.transform((valor) => valor || null)
);

export const InsumoSchema = v.object({
	codigo: v.pipe(v.string(), v.nonEmpty('Código requerido')),
	nombre: v.pipe(v.string(), v.nonEmpty('Nombre requerido')),
	marca: v.optional(textoCorto),
	variante: v.optional(textoCorto),
	tipo: v.pipe(v.string(), v.nonEmpty('Tipo requerido')),
	unidad: v.pipe(v.string(), v.nonEmpty('Unidad requerida')),
	costo_unitario: v.optional(v.pipe(v.number(), v.toMinValue(0)), 0),
	flete_porcentaje: v.optional(v.pipe(v.number(), v.toMinValue(0)), 0),
	observaciones: v.optional(v.string()),
	categoria_id: v.optional(v.pipe(v.string(), v.transform(Number), v.number())),
	proveedor_id: v.optional(v.pipe(v.string(), v.transform(Number), v.number())),
	copiar_de: v.optional(v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)))
});

export const InsumoSchemaUpdate = v.object({
	...v.omit(InsumoSchema, ['proveedor_id', 'copiar_de']).entries,
	id: v.string()
});

export const ImportarInsumosSchema = v.pipe(
	v.array(
		v.object({
			codigo: v.pipe(v.string(), v.nonEmpty('Código requerido')),
			nombre: v.pipe(v.string(), v.nonEmpty('Descripción requerida')),
			marca: v.optional(textoCorto),
			variante: v.optional(textoCorto),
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
