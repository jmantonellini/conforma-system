import * as v from 'valibot';
import { MENSAJE_TIPO_CAMBIO, MONEDAS, TIPO_CAMBIO_MINIMO } from '#lib/utils/moneda.ts';

const texto = (maximo = 500) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
const id = v.pipe(v.number(), v.integer(), v.minValue(1));

const LineaSchema = v.object({
	id: v.optional(id),
	insumo_id: v.optional(v.nullable(id)),
	presentacion_id: v.optional(v.nullable(id)),
	descripcion: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Cada renglón necesita una descripción'),
		v.maxLength(300)
	),
	codigo_proveedor: texto(60),
	unidad: texto(20),
	cantidad: v.pipe(v.number(), v.minValue(0.000001, 'La cantidad tiene que ser mayor a cero')),
	precio_unitario: v.optional(
		v.pipe(v.number(), v.minValue(0, 'El precio no puede ser negativo')),
		0
	)
});

export const OrdenSchema = v.object({
	id: v.optional(id),
	proveedor_id: v.number('Elegí el proveedor'),
	fecha: fechaTexto,
	fecha_entrega: v.optional(fechaTexto),
	moneda: v.picklist(MONEDAS),
	responsable_id: v.optional(v.nullable(id)),
	condiciones: texto(300),
	lugar_entrega: texto(300),
	deposito_id: v.optional(id),
	observaciones: texto(1000),
	lineas: v.pipe(v.array(LineaSchema), v.minLength(1, 'Agregá al menos un renglón'))
});

export const RecepcionCompraSchema = v.object({
	orden_id: id,
	fecha: fechaTexto,
	remito: texto(60),
	observaciones: texto(500),
	recibio_id: v.number('Indicá quién recibió la mercadería'),
	deposito_id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
	actualizar_costos: v.optional(v.boolean(), false),
	tipo_cambio: v.optional(v.pipe(v.number(), v.minValue(TIPO_CAMBIO_MINIMO, MENSAJE_TIPO_CAMBIO))),
	lineas: v.array(v.object({ linea_id: id, cantidad: v.pipe(v.number(), v.minValue(0)) }))
});

export const ACCIONES_ORDEN_COMPRA = ['enviar', 'cancelar', 'reabrir', 'cerrar'] as const;

export type DatosOrdenCompra = v.InferOutput<typeof OrdenSchema>;
export type DatosRecepcionCompra = v.InferOutput<typeof RecepcionCompraSchema>;
export type AccionOrdenCompra = (typeof ACCIONES_ORDEN_COMPRA)[number];
