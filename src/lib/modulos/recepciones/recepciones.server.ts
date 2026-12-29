import { error } from '@sveltejs/kit';
import { and, eq, or, type SQL } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import { empleados, recepciones_pieza, usuarios } from '#lib/server/db/schema/index.ts';

export type DuenoRecepcion = { cotizacionId?: number | null; pedidoId?: number | null };

export async function buscarRecepcion({ cotizacionId, pedidoId }: DuenoRecepcion) {
	const condiciones = [
		cotizacionId && eq(recepciones_pieza.cotizacion_id, cotizacionId),
		pedidoId && eq(recepciones_pieza.pedido_id, pedidoId)
	].filter((condicion): condicion is SQL => Boolean(condicion));
	if (!condiciones.length) return null;
	const [recepcion] = await db
		.select({
			id: recepciones_pieza.id,
			cotizacion_id: recepciones_pieza.cotizacion_id,
			pedido_id: recepciones_pieza.pedido_id,
			fecha_recepcion: recepciones_pieza.fecha_recepcion,
			llego_por: recepciones_pieza.llego_por,
			numero_guia: recepciones_pieza.numero_guia,
			estado_pieza: recepciones_pieza.estado_pieza,
			flete_pagado: recepciones_pieza.flete_pagado,
			recibido_por: empleados.nombre,
			usuario: usuarios.username
		})
		.from(recepciones_pieza)
		.leftJoin(usuarios, eq(usuarios.id, recepciones_pieza.recibido_por))
		.leftJoin(empleados, eq(empleados.id, usuarios.empleado_id))
		.where(or(...condiciones))
		.limit(1);
	if (!recepcion) return null;
	const { usuario, ...datos } = recepcion;
	return { ...datos, recibido_por: datos.recibido_por ?? usuario };
}

export async function recepcionDeEntidadTx(
	tx: Tx,
	recepcionId: number,
	columna: typeof recepciones_pieza.cotizacion_id | typeof recepciones_pieza.pedido_id,
	entidadId: number
) {
	const [previa] = await tx
		.select({ flete: recepciones_pieza.flete_pagado })
		.from(recepciones_pieza)
		.where(and(eq(recepciones_pieza.id, recepcionId), eq(columna, entidadId)))
		.for('update');
	if (!previa) error(404, 'Recepción no encontrada');
	return previa;
}
