import { and, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { adjuntos } from '#lib/server/db/schema/index.ts';
import { eliminarConMiniatura } from '#lib/server/archivos.ts';
import { Modulos } from '#lib/tipos.ts';
import type { Adjunto, TipoEntidadAdjunto } from '#lib/modulos/adjuntos/tipos.ts';

export const ENTIDADES_ADJUNTO = {
	cotizacion: { columna: adjuntos.cotizacion_id, modulo: Modulos.COTIZACIONES },
	pedido: { columna: adjuntos.pedido_id, modulo: Modulos.PEDIDOS },
	fabricacion: { columna: adjuntos.orden_fabricacion_id, modulo: Modulos.FABRICACION },
	producto: { columna: adjuntos.producto_id, modulo: Modulos.PRODUCTOS },
	unidad: { columna: adjuntos.unidad_fabricacion_id, modulo: Modulos.FABRICACION },
	entrega: { columna: adjuntos.orden_entrega_id, modulo: Modulos.ENTREGAS },
	empleado: { columna: adjuntos.empleado_id, modulo: Modulos.PERSONAL }
} as const satisfies Record<TipoEntidadAdjunto, unknown>;

type FilaPropietario = Pick<
	typeof adjuntos.$inferSelect,
	| 'cotizacion_id'
	| 'pedido_id'
	| 'orden_fabricacion_id'
	| 'producto_id'
	| 'unidad_fabricacion_id'
	| 'orden_entrega_id'
	| 'empleado_id'
>;

export function propietarioAdjunto(fila: FilaPropietario): Adjunto['propietario'] | null {
	if (fila.cotizacion_id) return { tipo: 'cotizacion', id: fila.cotizacion_id };
	if (fila.pedido_id) return { tipo: 'pedido', id: fila.pedido_id };
	if (fila.orden_fabricacion_id) return { tipo: 'fabricacion', id: fila.orden_fabricacion_id };
	if (fila.producto_id) return { tipo: 'producto', id: fila.producto_id };
	if (fila.unidad_fabricacion_id) return { tipo: 'unidad', id: fila.unidad_fabricacion_id };
	if (fila.orden_entrega_id) return { tipo: 'entrega', id: fila.orden_entrega_id };
	if (fila.empleado_id) return { tipo: 'empleado', id: fila.empleado_id };
	return null;
}

export async function listarAdjuntosRelacionados(relacion: {
	cotizacionId?: number | null;
	pedidoId?: number | null;
	ordenIds?: number[];
	unidadIds?: number[];
	productoPlanosId?: number | null;
	productosPlanosIds?: number[];
	empleadoId?: number;
}): Promise<Adjunto[]> {
	const planos = [
		...(relacion.productosPlanosIds ?? []),
		...(relacion.productoPlanosId ? [relacion.productoPlanosId] : [])
	];
	const condiciones = [
		relacion.cotizacionId && eq(adjuntos.cotizacion_id, relacion.cotizacionId),
		relacion.pedidoId && eq(adjuntos.pedido_id, relacion.pedidoId),
		relacion.ordenIds?.length && inArray(adjuntos.orden_fabricacion_id, relacion.ordenIds),
		relacion.unidadIds?.length && inArray(adjuntos.unidad_fabricacion_id, relacion.unidadIds),
		relacion.empleadoId && eq(adjuntos.empleado_id, relacion.empleadoId),
		planos.length && and(inArray(adjuntos.producto_id, planos), eq(adjuntos.categoria, 'plano'))
	].filter((condicion): condicion is SQL => Boolean(condicion));
	if (!condiciones.length) return [];

	const filas = await db
		.select()
		.from(adjuntos)
		.where(or(...condiciones))
		.orderBy(desc(adjuntos.created_at), desc(adjuntos.id));

	return filas.map((fila) => ({
		id: fila.id,
		nombre_original: fila.nombre_original,
		mime_type: fila.mime_type,
		categoria: fila.categoria,
		tamano_bytes: fila.tamano_bytes,
		created_at: fila.created_at,
		propietario: propietarioAdjunto(fila)!
	}));
}

export async function clavesAdjuntos(tipo: TipoEntidadAdjunto, id: number) {
	const filas = await db
		.select({ clave: adjuntos.archivo_key })
		.from(adjuntos)
		.where(eq(ENTIDADES_ADJUNTO[tipo].columna, id));
	return filas.map((fila) => fila.clave);
}

export async function eliminarArchivos(claves: string[]) {
	if (!claves.length) return;
	const enUso = await db
		.selectDistinct({ clave: adjuntos.archivo_key })
		.from(adjuntos)
		.where(inArray(adjuntos.archivo_key, claves));
	const usadas = new Set(enUso.map((fila) => fila.clave));
	await Promise.allSettled(
		[...new Set(claves)]
			.filter((clave) => !usadas.has(clave))
			.map((clave) => eliminarConMiniatura(clave))
	);
}

export async function espacioOcupado() {
	const unicos = db
		.selectDistinctOn([adjuntos.archivo_key], { bytes: adjuntos.tamano_bytes })
		.from(adjuntos)
		.orderBy(adjuntos.archivo_key)
		.as('unicos');
	const [total] = await db
		.select({
			archivos: sql<number>`count(*)::int`,
			bytes: sql<number>`coalesce(sum(${unicos.bytes}), 0)::float8`
		})
		.from(unicos);
	return total;
}
