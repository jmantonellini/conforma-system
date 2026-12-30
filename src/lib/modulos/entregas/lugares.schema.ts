import * as v from 'valibot';
import { leerCoordenadas } from './ubicacion';

const id = (mensaje: string) =>
	v.pipe(v.number(mensaje), v.integer(mensaje), v.minValue(1, mensaje));
const texto = (maximo: number) =>
	v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.maxLength(maximo, `Hasta ${maximo} caracteres`),
			v.transform((valor) => valor || null)
		),
		''
	);

export const LugarSchema = v.object({
	id: v.optional(id('Lugar inválido')),
	nombre: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Indicá el nombre del lugar'),
		v.maxLength(120, 'El nombre tiene hasta 120 caracteres')
	),
	contacto_id: id('Elegí el cliente'),
	deposito_id: id('Elegí el depósito que lo abastece'),
	direccion: texto(200),
	localidad: texto(100),
	provincia: texto(100),
	coordenadas: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.check(
				(valor) => !valor || !!leerCoordenadas(valor),
				'Pegá las coordenadas como las da Google Maps: -31.4201, -64.1888'
			),
			v.transform(leerCoordenadas)
		),
		''
	),
	observaciones: texto(1000),
	tope_mensual: v.optional(
		v.nullable(
			v.pipe(
				v.number('Ingresá un tope válido'),
				v.minValue(0.01, 'El tope tiene que ser mayor a cero'),
				v.maxValue(999_999_999, 'El tope es demasiado grande')
			)
		)
	),
	responsables: v.optional(
		v.pipe(
			v.array(id('Supervisor inválido')),
			v.maxLength(50),
			v.transform((ids) => [...new Set(ids)])
		),
		[]
	),
	activo: v.optional(v.boolean(), true)
});

export type DatosLugar = v.InferOutput<typeof LugarSchema>;
