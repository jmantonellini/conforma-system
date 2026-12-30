import * as v from 'valibot';

const texto = (maximo: number) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
export const idSchema = v.pipe(v.number(), v.integer(), v.minValue(1));
const cantidadHasta = v.pipe(v.number(), v.minValue(0, 'La cantidad no puede ser negativa'));

const lineasUnicas = <T extends { linea_id: number }>(lineas: T[]) =>
	new Set(lineas.map((linea) => linea.linea_id)).size === lineas.length;

const LineaPedidaSchema = v.object({
	insumo_id: idSchema,
	presentacion_id: v.optional(v.nullable(idSchema)),
	cantidad: v.pipe(v.number(), v.minValue(0.001, 'La cantidad tiene que ser mayor a cero'))
});

export const PedidoTopeSchema = v.object({
	lugar_id: idSchema,
	orden_id: v.optional(idSchema),
	lineas: v.pipe(v.array(LineaPedidaSchema), v.maxLength(200))
});

export const OrdenEntregaSchema = v.object({
	id: v.optional(idSchema),
	lugar_id: v.pipe(v.number('Elegí el lugar'), v.integer(), v.minValue(1, 'Elegí el lugar')),
	deposito_id: v.optional(idSchema),
	supervisor_id: v.optional(v.nullable(idSchema)),
	fecha_entrega: v.optional(v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'))),
	orden_compra_cliente: texto(60),
	notas: texto(2000),
	lineas: v.pipe(
		v.array(LineaPedidaSchema),
		v.minLength(1, 'Agregá al menos un insumo'),
		v.maxLength(200)
	)
});

export const PrepararSchema = v.object({
	id: idSchema,
	lineas: v.pipe(
		v.array(
			v.object({ linea_id: idSchema, insumo_id: v.optional(idSchema), cantidad: cantidadHasta })
		),
		v.check(lineasUnicas, 'Hay renglones repetidos')
	)
});

export const EntregarSchema = v.object({
	id: idSchema,
	clave: v.pipe(v.string(), v.uuid()),
	usuario_id: idSchema,
	entregada_at: v.pipe(
		v.string(),
		v.isoTimestamp(),
		v.transform((valor) => new Date(valor))
	),
	recibio: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá quién recibió'), v.maxLength(120)),
	lineas: v.pipe(
		v.array(v.object({ linea_id: idSchema, cantidad: cantidadHasta })),
		v.check(lineasUnicas, 'Hay renglones repetidos')
	)
});

export const AnularSchema = v.object({ id: idSchema, motivo: texto(300) });

export type DatosOrdenEntrega = v.InferOutput<typeof OrdenEntregaSchema>;
export type DatosPreparar = v.InferOutput<typeof PrepararSchema>;
export type DatosEntregar = v.InferOutput<typeof EntregarSchema>;
