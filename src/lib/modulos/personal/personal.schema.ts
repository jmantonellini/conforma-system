import * as v from 'valibot';
import { fechaInput } from '#lib/utils/fechas.ts';

export const idSchema = v.pipe(v.number(), v.integer(), v.minValue(1));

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
const requerido = (mensaje: string, maximo: number) =>
	v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty(mensaje),
		v.maxLength(maximo, `Hasta ${maximo} caracteres`)
	);

const diaExistente = (valor: string) => {
	const fecha = new Date(`${valor}T00:00:00Z`);
	return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
};
const dia = v.pipe(v.string(), v.check(diaExistente, 'Ingresá una fecha válida'));
const noFutura = v.check<string, string>(
	(valor) => valor <= fechaInput(),
	'La fecha no puede ser futura'
);
const diaOpcional = v.optional(
	v.union([
		v.pipe(
			v.literal(''),
			v.transform(() => null)
		),
		v.null(),
		dia
	]),
	null
);
const referencia = v.optional(v.nullable(idSchema), null);

export const EmpleadoPersonalSchema = v.pipe(
	v.object({
		id: v.optional(idSchema),
		nombre: requerido('Indicá el nombre', 100),
		apellido: requerido('Indicá el apellido', 100),
		legajo: texto(20),
		dni: texto(20),
		email: v.optional(
			v.pipe(
				v.string(),
				v.trim(),
				v.union([v.literal(''), v.pipe(v.string(), v.email('Email inválido'))]),
				v.transform((valor) => valor || null)
			),
			''
		),
		telefono: texto(60),
		direccion: texto(200),
		fecha_nacimiento: diaOpcional,
		fecha_ingreso: diaOpcional,
		sede_id: referencia,
		departamento_id: referencia,
		puesto_id: referencia,
		jefe_id: referencia,
		zona: texto(80),
		horas_semanales: v.optional(
			v.nullable(
				v.pipe(
					v.number('Ingresá las horas'),
					v.gtValue(0, 'Las horas tienen que ser mayores a cero'),
					v.maxValue(168, 'Una semana tiene 168 horas')
				)
			),
			null
		),
		convenio: texto(100),
		categoria: texto(100),
		notas: texto(4000)
	}),
	v.check(
		({ fecha_nacimiento }) => !fecha_nacimiento || fecha_nacimiento <= fechaInput(),
		'La fecha de nacimiento no puede ser futura'
	),
	v.check(
		({ fecha_nacimiento, fecha_ingreso }) =>
			!fecha_nacimiento || !fecha_ingreso || fecha_nacimiento < fecha_ingreso,
		'El ingreso tiene que ser posterior al nacimiento'
	)
);

export const BajaSchema = v.object({
	id: idSchema,
	fecha: v.pipe(dia, noFutura),
	motivo: texto(300),
	desactivar_usuario: v.optional(v.boolean(), false)
});

export const ReingresoSchema = v.object({
	id: idSchema,
	fecha: v.nullable(dia),
	activar_usuario: v.optional(v.boolean(), false)
});

export const EstructuraSchema = v.object({
	id: v.optional(idSchema),
	nombre: requerido('Indicá un nombre', 80),
	activo: v.optional(v.boolean(), true)
});

export type DatosEmpleado = v.InferOutput<typeof EmpleadoPersonalSchema>;
export type DatosBaja = v.InferOutput<typeof BajaSchema>;
export type DatosReingreso = v.InferOutput<typeof ReingresoSchema>;
export type DatosEstructura = v.InferOutput<typeof EstructuraSchema>;
