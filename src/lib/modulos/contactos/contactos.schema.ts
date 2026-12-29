import * as v from 'valibot';
import { esCuitValido } from '#lib/utils/cuit.ts';
import { MODALIDADES_ENTREGA } from '#lib/modulos/ventas/trabajo.ts';

const ContactoBaseSchema = {
	razon_social: v.pipe(v.string(), v.nonEmpty('La razón social es requerida')),
	nombre: v.optional(v.string()),
	apellido: v.optional(v.string()),
	cuit: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.check(
				(cuit) => cuit.trim() === '' || esCuitValido(cuit),
				'Ingresá un CUIT válido de 11 dígitos'
			)
		)
	),
	dni: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.maxLength(20),
			v.transform((valor) => valor.replace(/\D/g, '') || null)
		)
	),
	email: v.optional(v.string()),
	telefono: v.optional(v.string())
};

const textoEntrega = v.optional(
	v.pipe(
		v.string(),
		v.trim(),
		v.maxLength(300),
		v.transform((valor) => valor || null)
	)
);

const CheckboxBooleanSchema = v.optional(
	v.union([
		v.boolean(),
		v.pipe(
			v.picklist(['on', 'true']),
			v.transform(() => true)
		)
	]),
	false
);

const CamposEntregaContactoSchema = {
	entrega_transportista: textoEntrega,
	entrega_modalidad: v.optional(
		v.pipe(
			v.union([v.literal(''), v.picklist(MODALIDADES_ENTREGA)]),
			v.transform((valor) => valor || null)
		)
	),
	entrega_direccion: textoEntrega,
	entrega_localidad: textoEntrega,
	entrega_provincia: textoEntrega,
	entrega_codigo_postal: textoEntrega,
	entrega_recibe: textoEntrega,
	entrega_telefono: textoEntrega,
	entrega_indicaciones: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.maxLength(1000),
			v.transform((valor) => valor || null)
		)
	),
	entrega_consumidor_final: CheckboxBooleanSchema
};

const DireccionSchema = {
	pais: v.optional(v.string()),
	provincia: v.optional(v.string()),
	ciudad: v.optional(v.string()),
	codigo_postal: v.optional(v.string()),
	calle: v.optional(v.string()),
	numero: v.optional(v.string()),
	piso: v.optional(v.string()),
	departamento: v.optional(v.string())
};

const CuentaSchema = {
	porcentaje_compensacion: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(100)), 0),
	saldo_disponible: v.optional(v.pipe(v.number(), v.minValue(0)), 0),
	condiciones_pago: v.optional(v.string())
};

const RolSchema = v.picklist(['ninguno', 'cliente', 'distribuidor', 'proveedor']);

export const ContactoSchema = v.object({
	...ContactoBaseSchema,
	rol: RolSchema,
	es_distribuidor: CheckboxBooleanSchema,
	...CuentaSchema,
	codigo: v.optional(v.string()),
	contacto_nombre: v.optional(v.string()),
	contacto_email: v.optional(v.string()),
	contacto_telefono: v.optional(v.string()),
	...DireccionSchema,
	...CamposEntregaContactoSchema
});

export const ContactoUpdateSchema = v.object({
	...ContactoSchema.entries,
	rol: v.optional(RolSchema, 'ninguno'),
	es_cliente: v.optional(v.boolean()),
	id: v.string()
});

export const ImportarContactosSchema = v.pipe(
	v.array(
		v.object({
			razon_social: v.pipe(v.string(), v.nonEmpty('Razón social requerida')),
			nombre: v.optional(v.string()),
			apellido: v.optional(v.string()),
			cuit: v.optional(v.string()),
			email: v.optional(v.string()),
			telefono: v.optional(v.string()),
			...DireccionSchema,
			rol: v.optional(RolSchema, 'ninguno'),
			es_distribuidor: v.optional(v.boolean(), false),
			...CuentaSchema,
			codigo_proveedor: v.optional(v.string()),
			contacto_proveedor: v.optional(v.string())
		})
	),
	v.maxLength(5000, 'El archivo no puede superar 5000 filas')
);

export const ContactoRapidoSchema = v.object({
	razon_social: v.pipe(v.string(), v.trim(), v.nonEmpty('Ingresá nombre o razón social')),
	telefono: v.optional(v.pipe(v.string(), v.trim())),
	email: v.optional(v.pipe(v.string(), v.trim())),
	cuit: v.optional(v.string())
});
