import { notificar } from '#lib/modulos/notificaciones/notificaciones.server.ts';
import { PRIORIDAD_FABRICACION } from './tipos';
import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { form, command, requested } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { estadoPorSlug } from '#lib/server/estados.ts';
import { CrearOrdenSchema, EdicionOrdenSchema } from './fabricacion.schema';
import { editarOrdenServicio } from './edicion.server';
import {
	crearOrdenTx,
	eliminarOrdenServicio,
	estadoAnteriorAPausa,
	numerarUnidadesTx,
	reordenarOrdenesTx
} from './ordenes.server';
import { getHistorialPedido, getPedidoById, getPedidos } from '../pedidos/pedidos.remote';
import { getPendientesReceta } from '../insumos/insumos.remote';
import {
	getOrdenFabricacion,
	getOrdenesFabricacion,
	getHistorialUnidades
} from './fabricacion-consultas.remote';
import { getStockDisponibilidad } from '../stock/stock.remote';

import { cambiarEstadoUnidadTx } from './unidades.server';
const idDesdeTexto = v.pipe(v.union([v.string(), v.number()]), v.transform(Number), v.integer());

export const crearOrdenFabricacion = form(CrearOrdenSchema, async (data) => {
	const user = await requirePermission('fabricacion', 'create');
	const esParaStock = data.origen === 'stock';
	if (esParaStock) await requirePermission('stock', 'edit');
	if (esParaStock ? !data.producto_id : !data.linea_pedido_id) {
		error(400, esParaStock ? 'Seleccioná un producto' : 'Seleccioná una línea de pedido');
	}
	const estadoInicial = await estadoPorSlug('fabricacion', 'preparando_material');

	const [orden, unidades] = await db.transaction((tx) =>
		crearOrdenTx(tx, data, { usuarioId: user.id, estadoInicialId: estadoInicial.id })
	);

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
	const numeros = await db.transaction((tx) => numerarUnidadesTx(tx, ordenId, user.id));
	await Promise.all([
		getOrdenFabricacion(ordenId).refresh(),
		getHistorialUnidades(ordenId).refresh()
	]);
	return { numeros };
});

async function cambiarEstado(
	unidadId: number,
	destinoId: number | null,
	comentario: string | undefined,
	reapertura = false
) {
	const user = await requirePermission('fabricacion', 'edit');

	const ordenId = await db.transaction((tx) =>
		cambiarEstadoUnidadTx(tx, {
			unidadId,
			destinoId,
			comentario,
			reapertura,
			usuarioId: user.id
		})
	);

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
		await requirePermission('fabricacion', 'edit');
		const pausado = await estadoPorSlug('fabricacion', 'pausado');
		const anteriorId = await estadoAnteriorAPausa(unidad_id, pausado);

		return cambiarEstado(unidad_id, anteriorId, comentario ?? `Reanudado desde ${pausado.nombre}`);
	}
);

export const eliminarOrdenFabricacion = command(idDesdeTexto, async (id) => {
	await requirePermission('fabricacion', 'delete');
	await eliminarOrdenServicio(id);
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
		await db.transaction((tx) => reordenarOrdenesTx(tx, ordenes, user.id));
		await requested(getOrdenesFabricacion, 5).refreshAll();
		return { success: true };
	}
);
