import { error } from '@sveltejs/kit';
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import * as v from 'valibot';
import { db, type Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import {
	logs_cambios_estado,
	ordenes_fabricacion,
	productos,
	reservas_stock,
	unidades_fabricacion,
	lineas_pedido,
	empleados
} from '#lib/server/db/schema/index.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { clavesAdjuntos, eliminarArchivos } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { moverPedidoAutomatico } from '#lib/modulos/pedidos/pedidos.server.ts';
import { PEDIDO_SLUG } from '#lib/modulos/pedidos/tipos.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { siguientesNumeros } from './fabricacion.server';
import type { CrearOrdenSchema } from './fabricacion.schema';
import { ETIQUETA_PRIORIDAD, rangosNumeros, PRIORIDAD_FABRICACION } from './tipos';
import { exigirOrdenEliminableTx } from './unidades.server';

export async function crearOrdenTx(
	tx: Tx,
	data: v.InferOutput<typeof CrearOrdenSchema>,
	{ usuarioId, estadoInicialId }: { usuarioId: number; estadoInicialId: number }
) {
	const esParaStock = data.origen === 'stock';
	let cantidadTotal = Number(data.cantidad_total);
	let pedidoId: number | undefined;
	let lineas: { id: number; cantidad: number }[] = [];
	if (esParaStock) {
		const [producto] = await tx
			.select({ id: productos.id })
			.from(productos)
			.where(eq(productos.id, data.producto_id!));
		if (!producto) error(404, 'Producto no encontrado');
	} else {
		const ids = [
			...new Set([data.linea_pedido_id!, ...data.lineas_adicionales.map(Number)])
		].filter((lineaId) => Number.isSafeInteger(lineaId) && lineaId > 0);
		const encontradas = await tx
			.select({
				id: lineas_pedido.id,
				pedido_id: lineas_pedido.pedido_id,
				cantidad: lineas_pedido.cantidad,
				orden_linea: lineas_pedido.orden_linea,
				es_flete: lineas_pedido.es_flete_recepcion
			})
			.from(lineas_pedido)
			.where(inArray(lineas_pedido.id, ids))
			.for('update');
		const principal = encontradas.find((linea) => linea.id === data.linea_pedido_id);
		if (!principal || encontradas.length !== ids.length) {
			error(404, 'Línea de pedido no encontrada');
		}
		if (encontradas.some((linea) => linea.pedido_id !== principal.pedido_id)) {
			error(400, 'Todas las líneas tienen que ser del mismo pedido');
		}
		if (encontradas.some((linea) => linea.es_flete)) {
			error(400, 'El flete de recepción no se fabrica');
		}
		const [conOrden] = await tx
			.select({ id: unidades_fabricacion.linea_pedido_id })
			.from(unidades_fabricacion)
			.where(inArray(unidades_fabricacion.linea_pedido_id, ids))
			.limit(1);
		const [conOrdenPrincipal] = await tx
			.select({ id: ordenes_fabricacion.id })
			.from(ordenes_fabricacion)
			.where(inArray(ordenes_fabricacion.linea_pedido_id, ids))
			.limit(1);
		if (conOrden || conOrdenPrincipal) {
			error(409, 'Alguna de las líneas ya tiene una orden de fabricación');
		}
		if (ids.length > 1) {
			const [reservada] = await tx
				.select({ id: reservas_stock.id })
				.from(reservas_stock)
				.where(
					and(inArray(reservas_stock.linea_pedido_id, ids), eq(reservas_stock.estado, 'reservada'))
				)
				.limit(1);
			if (reservada) error(409, 'Alguna de las líneas se entrega con stock reservado');
			if (encontradas.some((linea) => !Number.isInteger(Number(linea.cantidad)))) {
				error(400, 'Las cantidades de las líneas tienen que ser enteras');
			}
		}
		pedidoId = principal.pedido_id;
		lineas = [
			principal,
			...encontradas
				.filter((linea) => linea.id !== principal.id)
				.sort((a, b) => (a.orden_linea ?? 0) - (b.orden_linea ?? 0) || a.id - b.id)
		].map((linea) => ({ id: linea.id, cantidad: Number(linea.cantidad) }));
		if (lineas.length > 1) {
			cantidadTotal = lineas.reduce((total, linea) => total + linea.cantidad, 0);
		}
	}
	if (!Number.isSafeInteger(cantidadTotal) || cantidadTotal < 1) {
		error(400, 'La cantidad debe ser un entero mayor a cero');
	}

	await exigirExistentes(tx, empleados, data.asignado_a || null, 'Empleado no encontrado');
	const [creada] = await tx
		.insert(ordenes_fabricacion)
		.values({
			nombre_trabajo: data.nombre_trabajo,
			linea_pedido_id: esParaStock ? null : data.linea_pedido_id!,
			producto_id: esParaStock ? data.producto_id! : null,
			es_para_stock: esParaStock,
			cantidad_total: cantidadTotal,
			prioridad: data.prioridad,
			fecha_fin_estimada: data.fecha_fin_estimada ? fechaDesdeInput(data.fecha_fin_estimada) : null,
			asignado_a: data.asignado_a || null,
			observaciones: data.observaciones
		})
		.returning();

	const numeros = data.numerar ? await siguientesNumeros(tx, cantidadTotal) : [];
	const lineaDeUnidad = lineas.length
		? lineas.flatMap((linea) =>
				Array.from({ length: lineas.length > 1 ? linea.cantidad : cantidadTotal }, () => linea.id)
			)
		: [];
	const unidades = await tx
		.insert(unidades_fabricacion)
		.values(
			Array.from({ length: cantidadTotal }, (_, indice) => ({
				orden_fabricacion_id: creada.id,
				linea_pedido_id: lineaDeUnidad[indice] ?? null,
				numero_serie: `${creada.id}-${String(indice + 1).padStart(3, '0')}`,
				numero: numeros[indice] ?? null,
				estado_id: estadoInicialId
			}))
		)
		.returning();

	if (pedidoId) {
		await moverPedidoAutomatico(tx, pedidoId, {
			desde: [PEDIDO_SLUG.PENDIENTE],
			hacia: PEDIDO_SLUG.PREPARANDO_MATERIAL,
			usuarioId: usuarioId,
			comentario: `Orden de fabricación #${creada.id} creada`
		});
	}
	return [creada, unidades] as const;
}

export async function numerarUnidadesTx(tx: Tx, ordenId: number, usuarioId: number) {
	const sinNumero = await tx
		.select({ id: unidades_fabricacion.id })
		.from(unidades_fabricacion)
		.where(
			and(
				eq(unidades_fabricacion.orden_fabricacion_id, ordenId),
				isNull(unidades_fabricacion.numero)
			)
		)
		.orderBy(unidades_fabricacion.id)
		.for('update');
	if (!sinNumero.length) error(409, 'Todas las unidades ya tienen número');
	const numeros = await siguientesNumeros(tx, sinNumero.length);
	for (const [indice, unidad] of sinNumero.entries()) {
		await tx
			.update(unidades_fabricacion)
			.set({ numero: numeros[indice], updated_at: new Date() })
			.where(eq(unidades_fabricacion.id, unidad.id));
	}
	await registrarAuditoria(tx, {
		entidad: 'orden_fabricacion',
		entidadId: ordenId,
		usuarioId,
		accion: 'numeracion',
		detalle: `Números asignados: ${rangosNumeros(numeros)}`
	});
	return numeros;
}

export async function reordenarOrdenesTx(
	tx: Tx,
	ordenes: {
		id: number;
		prioridad: (typeof PRIORIDAD_FABRICACION)[keyof typeof PRIORIDAD_FABRICACION];
	}[],
	usuarioId: number
) {
	const actuales = await tx
		.select({ id: ordenes_fabricacion.id, prioridad: ordenes_fabricacion.prioridad })
		.from(ordenes_fabricacion)
		.where(
			inArray(
				ordenes_fabricacion.id,
				ordenes.map((orden) => orden.id)
			)
		);
	const prioridadActual = new Map(actuales.map((orden) => [orden.id, orden.prioridad ?? 0]));
	for (const [indice, orden] of ordenes.entries()) {
		if (!prioridadActual.has(orden.id)) error(404, `OF-${orden.id} no encontrada`);
		const anterior = prioridadActual.get(orden.id)!;
		await tx
			.update(ordenes_fabricacion)
			.set({ posicion: indice + 1, prioridad: orden.prioridad })
			.where(eq(ordenes_fabricacion.id, orden.id));
		if (anterior !== orden.prioridad) {
			await registrarAuditoria(tx, {
				entidad: 'orden_fabricacion',
				entidadId: orden.id,
				usuarioId,
				accion: 'edicion',
				detalle: `Prioridad: ${ETIQUETA_PRIORIDAD[anterior].nombre} → ${ETIQUETA_PRIORIDAD[orden.prioridad].nombre}`
			});
		}
	}
}

export async function estadoAnteriorAPausa(
	unidadId: number,
	pausado: { id: number },
	ejecutor: Tx | typeof db = db
) {
	const [unidad] = await ejecutor
		.select({ estado_id: unidades_fabricacion.estado_id })
		.from(unidades_fabricacion)
		.where(eq(unidades_fabricacion.id, unidadId));
	if (!unidad) error(404, `Unidad ${unidadId} no encontrada`);
	if (unidad.estado_id !== pausado.id) error(409, 'La unidad no está pausada');

	const [anterior] = await ejecutor
		.select({ estado_id: logs_cambios_estado.estado_anterior_id })
		.from(logs_cambios_estado)
		.where(
			and(
				eq(logs_cambios_estado.entidad_tipo, 'unidad'),
				eq(logs_cambios_estado.entidad_id, unidadId),
				eq(logs_cambios_estado.estado_nuevo_id, pausado.id),
				ne(logs_cambios_estado.estado_anterior_id, pausado.id)
			)
		)
		.orderBy(desc(logs_cambios_estado.created_at), desc(logs_cambios_estado.id))
		.limit(1);
	if (!anterior?.estado_id) error(409, 'No hay estado anterior para reanudar');

	return anterior.estado_id;
}

export async function eliminarOrdenServicio(id: number) {
	const claves = await clavesAdjuntos('fabricacion', id);
	await db.transaction(async (tx) => {
		const [orden] = await tx
			.select({ id: ordenes_fabricacion.id })
			.from(ordenes_fabricacion)
			.where(eq(ordenes_fabricacion.id, id))
			.for('update');
		if (!orden) error(404, 'Orden no encontrada');
		await exigirOrdenEliminableTx(tx, id);
		await tx.delete(ordenes_fabricacion).where(eq(ordenes_fabricacion.id, id));
	});
	await eliminarArchivos(claves);
}
