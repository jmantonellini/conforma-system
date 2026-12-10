import * as v from 'valibot';
import { problemaSubdominio } from './subdominio';

const opcional = v.optional(v.pipe(v.string(), v.trim()), '');

const subdominio = v.pipe(
	v.string(),
	v.trim(),
	v.toLowerCase(),
	v.check(
		(valor) => !problemaSubdominio(valor),
		(issue) => problemaSubdominio(issue.input as string) ?? 'Subdominio inválido'
	)
);

export const NuevaEmpresaSchema = v.object({
	razon_social: v.pipe(v.string(), v.trim(), v.nonEmpty('Poné la razón social'), v.maxLength(120)),
	subdominio,
	cuit: v.optional(
		v.union([
			v.literal(''),
			v.pipe(
				v.string(),
				v.transform((valor) => valor.replace(/\D/g, '')),
				v.length(11, 'El CUIT tiene 11 dígitos'),
				v.transform((d) => `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`)
			)
		]),
		''
	),
	email: v.optional(
		v.union([v.literal(''), v.pipe(v.string(), v.trim(), v.email('Email inválido'))]),
		''
	),
	nombre: v.pipe(v.string(), v.trim(), v.nonEmpty('Poné el nombre del administrador')),
	apellido: opcional,
	username: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.nonEmpty('Usuario requerido')),
	password: v.pipe(v.string(), v.minLength(8, 'La contraseña debe tener al menos 8 caracteres')),
	modulos: v.optional(v.array(v.string()), []),
	precio_mensual: v.pipe(
		v.string(),
		v.transform((valor) => Number(valor.replace(/\./g, '').replace(',', '.'))),
		v.number('Poné el precio mensual'),
		v.minValue(1, 'El precio mensual tiene que ser mayor a cero')
	)
});

export type NuevaEmpresa = v.InferOutput<typeof NuevaEmpresaSchema>;

export const EdicionEmpresaSchema = v.object({
	empresa_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
	subdominio,
	modulos: v.array(v.string()),
	facturacion: v.picklist(['suscripcion', 'exenta']),
	precio_mensual: v.pipe(v.number(), v.minValue(1, 'El precio mensual tiene que ser mayor a cero')),
	prueba_hasta: v.nullable(v.pipe(v.string(), v.isoDate('Fecha inválida')))
});
