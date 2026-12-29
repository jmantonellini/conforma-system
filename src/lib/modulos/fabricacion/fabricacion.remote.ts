import {
	notificar,
	participantesOrden
} from '#lib/modulos/notificaciones/notificaciones.server.ts';
import {
	ESTADO_FABRICACION,
	ETIQUETA_PRIORIDAD,
	PRIORIDAD_FABRICACION,
	etiquetaUnidad,
	rangosNumeros
} from './tipos';
import { siguientesNumeros } from './fabricacion.server';
import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { form, command, requested } from '$app/server';
import { db, type Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import {
	estados,
	logs_cambios_estado,
	movimientos_stock,
	ordenes_fabricacion,
	productos,
	reservas_stock,
	unidades_fabricacion,
	lineas_pedido,
	pedidos,
	empleados
} from '#lib/server/db/schema/index.ts';
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { estadoPorSlug, registrarCambioEstado, validarTransicion } from '#lib/server/estados.ts';
import { clavesAdjuntos, eliminarArchivos } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { moverPedidoAutomatico } from '#lib/modulos/pedidos/pedidos.server.ts';
import { registrarIngresoProduccionTx } from '#lib/modulos/stock/stock.server.ts';
import { PEDIDO_SLUG } from '#lib/modulos/pedidos/tipos.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { CrearOrdenSchema, EdicionOrdenSchema } from './fabricacion.schema';
import { editarOrdenServicio } from './edicion.server';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { getHistorialPedido, getPedidoById, getPedidos } from '../pedidos/pedidos.remote';
import { getPendientesReceta } from '../insumos/insumos.remote';
import {
	getOrdenFabricacion,
	getOrdenesFabricacion,
	getHistorialUnidades
} from './fabricacion-consultas.remote';
import { getStockDisponibilidad } from '../stock/stock.remote';

const idDesdeTexto = v.pipe(v.union([v.string(), v.number()]), v.transform(Number), v.integer());

export const crearOrdenFabricacion = form(CrearOrdenSchema, async (data) => {
	const user = await requirePermission('fabricacion', 'create');
	const esParaStock = data.origen === 'stock';
	if (esParaStock) await requirePermission('stock', 'edit');
	if (esParaStock ? !data.producto_id : !data.linea_pedido_id) {
		error(400, esParaStock ? 'Seleccioná un producto' : 'Seleccioná una línea de pedido');
	}
	let cantidadTotal = Number(data.cantidad_total);
	const estadoInicial = await estadoPorSlug('fabricacion', 'preparando_material');

	const [orden, unidades] = await db.transaction(async (tx) => {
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
						and(
							inArray(reservas_stock.linea_pedido_id, ids),
							eq(reservas_stock.estado, 'reservada')
						)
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
				fecha_fin_estimada: data.fecha_fin_estimada
					? fechaDesdeInput(data.fecha_fin_estimada)
					: null,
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
					estado_id: estadoInicial.id
				}))
			)
			.returning();

		if (pedidoId) {
			await moverPedidoAutomatico(tx, pedidoId, {
				desde: [PEDIDO_SLUG.PENDIENTE],
				hacia: PEDIDO_SLUG.PREPARANDO_MATERIAL,
				usuarioId: user.id,
				comentario: `Orden de fabricación #${creada.id} creada`
			});
		}
		return [creada, unidades] as const;
	});

	await notificar(
		{ empleados: [orden.asignado_a] },
		{
			modulo: 'fabricacion',
			titulo: `Te asignaron la OF-${orden.id}`,
			mensaje: `${orden.nombre_trabajo} · ${orden.cantidad_total} ${orden.cantidad_total === 1 ? 'unidad' : 'unidades'}`,
			link: `/fabricacion/${orden.id}`
		},
		{ actor: user.id }
	);
	requested(getOrdenesFabricacion, 1).refreshAll();
	return { success: true, orden, unidades };
});

export const numerarUnidades = command(idDesdeTexto, async (ordenId) => {
	const user = await requirePermission('fabricacion', 'edit');
	const numeros = await db.transaction(async (tx) => {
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
			usuarioId: user.id,
			accion: 'numeracion',
			detalle: `Números asignados: ${rangosNumeros(numeros)}`
		});
		return numeros;
	});
	await Promise.all([
		getOrdenFabricacion(ordenId).refresh(),
		getHistorialUnidades(ordenId).refresh()
	]);
	return { numeros };
});

async function completarPedidoSiTermino(tx: Tx, ordenId: number, usuarioId: number) {
	const [orden] = await tx
		.select({ pedido_id: lineas_pedido.pedido_id })
		.from(ordenes_fabricacion)
		.innerJoin(lineas_pedido, eq(lineas_pedido.id, ordenes_fabricacion.linea_pedido_id))
		.where(eq(ordenes_fabricacion.id, ordenId));
	if (!orden) return;

	const [pendiente] = await tx
		.select({ id: unidades_fabricacion.id })
		.from(unidades_fabricacion)
		.innerJoin(estados, eq(estados.id, unidades_fabricacion.estado_id))
		.innerJoin(
			ordenes_fabricacion,
			eq(ordenes_fabricacion.id, unidades_fabricacion.orden_fabricacion_id)
		)
		.innerJoin(lineas_pedido, eq(lineas_pedido.id, ordenes_fabricacion.linea_pedido_id))
		.where(and(eq(lineas_pedido.pedido_id, orden.pedido_id), eq(estados.es_final, false)))
		.limit(1);
	if (pendiente) return;

	await moverPedidoAutomatico(tx, orden.pedido_id, {
		desde: [
			PEDIDO_SLUG.PENDIENTE,
			PEDIDO_SLUG.PREPARANDO_MATERIAL,
			PEDIDO_SLUG.EN_PRODUCCION,
			PEDIDO_SLUG.DEMORADO
		],
		hacia: PEDIDO_SLUG.COMPLETADO,
		usuarioId,
		comentario: 'Fabricación finalizada'
	});
}

async function iniciarProduccionPedido(tx: Tx, ordenId: number, usuarioId: number) {
	const [orden] = await tx
		.select({ pedido_id: lineas_pedido.pedido_id })
		.from(ordenes_fabricacion)
		.innerJoin(lineas_pedido, eq(lineas_pedido.id, ordenes_fabricacion.linea_pedido_id))
		.where(eq(ordenes_fabricacion.id, ordenId));
	if (!orden) return;
	await moverPedidoAutomatico(tx, orden.pedido_id, {
		desde: [PEDIDO_SLUG.PENDIENTE, PEDIDO_SLUG.PREPARANDO_MATERIAL],
		hacia: PEDIDO_SLUG.EN_PRODUCCION,
		usuarioId,
		comentario: `OF-${ordenId} en producción`
	});
}

async function reabrirPedidoDeOrden(tx: Tx, ordenId: number, usuarioId: number, motivo: string) {
	const [pedido] = await tx
		.select({ id: pedidos.id, slug: estados.slug, numero: pedidos.numero_pedido })
		.from(ordenes_fabricacion)
		.innerJoin(lineas_pedido, eq(lineas_pedido.id, ordenes_fabricacion.linea_pedido_id))
		.innerJoin(pedidos, eq(pedidos.id, lineas_pedido.pedido_id))
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(eq(ordenes_fabricacion.id, ordenId));
	if (!pedido) return;
	if (pedido.slug === PEDIDO_SLUG.ENTREGADO || pedido.slug === PEDIDO_SLUG.CANCELADO) {
		error(409, `El pedido ${pedido.numero} ya está cerrado: no se puede reabrir la unidad`);
	}
	await moverPedidoAutomatico(tx, pedido.id, {
		desde: [PEDIDO_SLUG.COMPLETADO],
		hacia: PEDIDO_SLUG.EN_PRODUCCION,
		usuarioId,
		comentario: `OF-${ordenId} reabierta: ${motivo}`
	});
}

async function cambiarEstado(
	unidadId: number,
	destinoId: number | null,
	comentario: string | undefined,
	reapertura = false
) {
	const user = await requirePermission('fabricacion', 'edit');

	const ordenId = await db.transaction(async (tx) => {
		const [unidad] = await tx
			.select({
				id: unidades_fabricacion.id,
				numero_serie: unidades_fabricacion.numero_serie,
				numero: unidades_fabricacion.numero,
				estado_id: unidades_fabricacion.estado_id,
				es_defectuoso: unidades_fabricacion.es_defectuoso,
				orden_id: ordenes_fabricacion.id,
				es_para_stock: ordenes_fabricacion.es_para_stock,
				producto_id: ordenes_fabricacion.producto_id,
				ingreso_stock: movimientos_stock.id
			})
			.from(unidades_fabricacion)
			.innerJoin(
				ordenes_fabricacion,
				eq(ordenes_fabricacion.id, unidades_fabricacion.orden_fabricacion_id)
			)
			.leftJoin(
				movimientos_stock,
				eq(movimientos_stock.unidad_fabricacion_id, unidades_fabricacion.id)
			)
			.where(eq(unidades_fabricacion.id, unidadId))
			.for('update', { of: unidades_fabricacion });
		if (!unidad) error(404, `Unidad ${unidadId} no encontrada`);

		let destino;
		if (reapertura) {
			const [origen] = await tx
				.select({ es_final: estados.es_final })
				.from(estados)
				.where(eq(estados.id, unidad.estado_id));
			if (!origen?.es_final) error(409, `La unidad ${etiquetaUnidad(unidad)} no está terminada`);
			destino = await estadoPorSlug('fabricacion', ESTADO_FABRICACION.EN_PRODUCCION, tx);
		} else {
			destino = await validarTransicion(tx, unidad.estado_id, destinoId!);
		}
		if (unidad.ingreso_stock && !destino.es_final) {
			error(409, 'No se puede reabrir una unidad que ya ingresó al stock');
		}
		if (reapertura) {
			await reabrirPedidoDeOrden(tx, unidad.orden_id, user.id, comentario ?? '');
		}

		await tx
			.update(unidades_fabricacion)
			.set({ estado_id: destino.id, comentario_estado: comentario?.trim() || null })
			.where(eq(unidades_fabricacion.id, unidadId));
		await registrarCambioEstado(tx, {
			flujo: 'fabricacion',
			entidadId: unidadId,
			usuarioId: user.id,
			anteriorId: unidad.estado_id,
			nuevoId: destino.id,
			comentario
		});

		if (
			destino.es_final ||
			destino.slug === ESTADO_FABRICACION.EN_PRODUCCION ||
			destino.slug === ESTADO_FABRICACION.LIMPIEZA
		) {
			await iniciarProduccionPedido(tx, unidad.orden_id, user.id);
		}

		if (destino.slug === ESTADO_FABRICACION.PAUSADO) {
			await notificar(
				await participantesOrden(unidad.orden_id, tx),
				{
					modulo: 'fabricacion',
					titulo: `Producción pausada en OF-${unidad.orden_id}`,
					mensaje: `Unidad ${etiquetaUnidad(unidad)}${comentario ? ` · ${comentario}` : ''}`,
					link: `/fabricacion/${unidad.orden_id}`
				},
				{ actor: user.id, ejecutor: tx }
			);
		}

		if (destino.es_final) {
			if (unidad.es_para_stock && unidad.producto_id && !unidad.es_defectuoso) {
				await registrarIngresoProduccionTx(tx, {
					productoId: unidad.producto_id,
					unidadId,
					usuarioId: user.id
				});
			}
			await completarPedidoSiTermino(tx, unidad.orden_id, user.id);
		}
		return unidad.orden_id;
	});

	requested(getPedidos, 1).refreshAll();
	getStockDisponibilidad().refresh();
	getOrdenFabricacion(ordenId).refresh();
	getHistorialUnidades(ordenId).refresh();
	return { success: true };
}

export const cambiarEstadoUnidad = command(
	v.object({
		unidad_id: idDesdeTexto,
		estado_destino_id: idDesdeTexto,
		comentario: v.optional(v.string())
	}),
	({ unidad_id, estado_destino_id, comentario }) =>
		cambiarEstado(unidad_id, estado_destino_id, comentario)
);

export const reabrirUnidad = command(
	v.object({
		unidad_id: idDesdeTexto,
		motivo: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Contá por qué se reabre'),
			v.maxLength(500, 'El motivo es demasiado largo')
		)
	}),
	({ unidad_id, motivo }) => cambiarEstado(unidad_id, null, motivo, true)
);

export const reanudarUnidad = command(
	v.object({ unidad_id: idDesdeTexto, comentario: v.optional(v.string()) }),
	async ({ unidad_id, comentario }) => {
		const pausado = await estadoPorSlug('fabricacion', 'pausado');
		const [unidad] = await db
			.select({ estado_id: unidades_fabricacion.estado_id })
			.from(unidades_fabricacion)
			.where(eq(unidades_fabricacion.id, unidad_id));
		if (!unidad) error(404, `Unidad ${unidad_id} no encontrada`);
		if (unidad.estado_id !== pausado.id) error(409, 'La unidad no está pausada');

		const [anterior] = await db
			.select({ estado_id: logs_cambios_estado.estado_anterior_id })
			.from(logs_cambios_estado)
			.where(
				and(
					eq(logs_cambios_estado.entidad_tipo, 'unidad'),
					eq(logs_cambios_estado.entidad_id, unidad_id),
					eq(logs_cambios_estado.estado_nuevo_id, pausado.id),
					ne(logs_cambios_estado.estado_anterior_id, pausado.id)
				)
			)
			.orderBy(desc(logs_cambios_estado.created_at), desc(logs_cambios_estado.id))
			.limit(1);
		if (!anterior?.estado_id) error(409, 'No hay estado anterior para reanudar');

		return cambiarEstado(
			unidad_id,
			anterior.estado_id,
			comentario ?? `Reanudado desde ${pausado.nombre}`
		);
	}
);

export const eliminarOrdenFabricacion = command(idDesdeTexto, async (id) => {
	await requirePermission('fabricacion', 'delete');
	const [terminada] = await db
		.select({ id: unidades_fabricacion.id })
		.from(unidades_fabricacion)
		.innerJoin(estados, eq(estados.id, unidades_fabricacion.estado_id))
		.where(and(eq(unidades_fabricacion.orden_fabricacion_id, id), eq(estados.es_final, true)))
		.limit(1);
	if (terminada) error(409, 'No se puede eliminar una orden con unidades terminadas');

	const claves = await clavesAdjuntos('fabricacion', id);
	await db.delete(ordenes_fabricacion).where(eq(ordenes_fabricacion.id, id));
	await eliminarArchivos(claves);
	await requested(getOrdenesFabricacion, 5).refreshAll();
	return { success: true };
});

export const editarOrdenFabricacion = command(EdicionOrdenSchema, async (data) => {
	const user = await requirePermission('fabricacion', 'edit');
	if (data.producto_id !== null) await requirePermission('pedidos', 'edit');
	const { cambios, orden } = await editarOrdenServicio(data, user.id);
	if (!orden) return { cambios };

	if (orden.asignado_nuevo) {
		await notificar(
			{ empleados: [orden.asignado_nuevo] },
			{
				modulo: 'fabricacion',
				titulo: `Te asignaron la OF-${orden.id}`,
				mensaje: orden.nombre_trabajo,
				link: `/fabricacion/${orden.id}`
			},
			{ actor: user.id }
		);
	}
	getOrdenFabricacion(orden.id).refresh();
	getHistorialUnidades(orden.id).refresh();
	requested(getOrdenesFabricacion, 1).refreshAll();
	if (orden.cambia_producto) getPendientesReceta(orden.id).refresh();
	if (orden.pedido_id) {
		getPedidoById(orden.pedido_id).refresh();
		getHistorialPedido(orden.pedido_id).refresh();
		requested(getPedidos, 1).refreshAll();
	}
	return { cambios };
});

export const reordenarOrdenes = command(
	v.pipe(
		v.array(
			v.object({
				id: v.pipe(v.number(), v.integer()),
				prioridad: v.picklist(Object.values(PRIORIDAD_FABRICACION))
			})
		),
		v.minLength(1),
		v.maxLength(500)
	),
	async (ordenes) => {
		const user = await requirePermission('fabricacion', 'edit');
		await db.transaction(async (tx) => {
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
						usuarioId: user.id,
						accion: 'edicion',
						detalle: `Prioridad: ${ETIQUETA_PRIORIDAD[anterior].nombre} → ${ETIQUETA_PRIORIDAD[orden.prioridad].nombre}`
					});
				}
			}
		});
		await requested(getOrdenesFabricacion, 5).refreshAll();
		return { success: true };
	}
);
