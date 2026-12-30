import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { historialAuditoria } from '#lib/server/auditoria.ts';
import { puedeVerImportes, tienePermiso } from '#lib/server/auth/permissions.ts';
import { direction } from '#lib/server/listados.ts';
import { depositosActivos } from '#lib/modulos/insumos/depositos.server.ts';
import { requireEntregas } from './acceso.server';
import { anularOrdenTx, cargarOrdenTx, prepararOrdenTx, reabrirOrdenTx } from './circuito.server';
import { comprobantesEntrega } from './comprobantes.server';
import {
	insumosEntrega,
	listarOrdenesEntrega,
	obtenerOrdenEntrega,
	presentacionesEntrega
} from './consultas.server';
import { NOTAS_ENTREGA } from './filtros-ordenes';
import { listarLugares } from './lugares.server';
import {
	AnularSchema,
	OrdenEntregaSchema,
	PedidoTopeSchema,
	PrepararSchema,
	idSchema
} from './ordenes.schema';
import { eliminarOrdenEntregaTx, guardarOrdenEntregaTx } from './ordenes.server';
import { ESTADOS_ENTREGA, ORDEN_ORDENES_ENTREGA, estaAbierta } from './tipos';
import { topeVisible } from './tope';
import { topeConPedido } from './tope.server';

export const getOrdenesEntrega = query(
	v.object({
		search: v.optional(v.string()),
		estados: v.optional(v.array(v.picklist(ESTADOS_ENTREGA))),
		fecha: v.optional(v.string()),
		depositos: v.optional(v.array(idSchema)),
		supervisores: v.optional(v.array(idSchema)),
		notas: v.optional(v.picklist(NOTAS_ENTREGA)),
		sort: v.optional(v.picklist(ORDEN_ORDENES_ENTREGA)),
		direction,
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
	}),
	async (filtros) => {
		const { acceso } = await requireEntregas('view');
		return listarOrdenesEntrega(filtros, acceso);
	}
);

export const getOrdenEntrega = query(idSchema, async (id) => {
	const { user, acceso } = await requireEntregas('view');
	const orden = await obtenerOrdenEntrega(id, acceso);
	const [historial, comprobantes, tope] = await Promise.all([
		historialAuditoria('orden_entrega', [id]),
		comprobantesEntrega(id),
		estaAbierta(orden.estado)
			? topeConPedido({ lugar_id: orden.lugar_id, lineas: [] }, acceso)
			: null
	]);
	return {
		...orden,
		historial,
		tope: tope && topeVisible(tope, await puedeVerImportes(user, 'insumos')),
		comprobantes: comprobantes.map(({ id, categoria, nombre }) => ({ id, categoria, nombre }))
	};
});

export const getDepositosEntrega = query(async () => {
	await requireEntregas('view');
	return depositosActivos(db);
});

export const buscarLugaresEntrega = query(v.string(), async (search) => {
	const { acceso } = await requireEntregas('view');
	const { data } = await listarLugares({ search, estado: 'activos', limit: 50 }, acceso);
	return data;
});

export const buscarInsumosEntrega = query(v.string(), async (busqueda) => {
	await requireEntregas('view');
	return insumosEntrega(busqueda);
});

export const getPresentacionesEntrega = query(v.array(idSchema), async (ids) => {
	await requireEntregas('view');
	return ids.length ? presentacionesEntrega(ids) : [];
});

export const getTopeDelPedido = query(PedidoTopeSchema, async (pedido) => {
	const { user, acceso } = await requireEntregas('view');
	const tope = await topeConPedido(pedido, acceso);
	return tope && topeVisible(tope, await puedeVerImportes(user, 'insumos'));
});

export const guardarOrdenEntrega = command(OrdenEntregaSchema, async (datos) => {
	const { acceso } = await requireEntregas(datos.id ? 'edit' : 'create');
	const id = await db.transaction((tx) => guardarOrdenEntregaTx(tx, datos, acceso));
	if (datos.id) await getOrdenEntrega(id).refresh();
	return { id };
});

export const eliminarOrdenEntrega = command(idSchema, async (id) => {
	const { acceso } = await requireEntregas('delete');
	await db.transaction((tx) => eliminarOrdenEntregaTx(tx, id, acceso));
});

async function actorPreparacion() {
	const { user, acceso } = await requireEntregas('preparar');
	return { acceso, empleadoId: user.empleado_id };
}

export const prepararOrden = command(PrepararSchema, async (datos) => {
	const actor = await actorPreparacion();
	await db.transaction((tx) => prepararOrdenTx(tx, datos, actor));
	await getOrdenEntrega(datos.id).refresh();
});

export const cargarOrden = command(idSchema, async (id) => {
	const actor = await actorPreparacion();
	await db.transaction((tx) => cargarOrdenTx(tx, id, actor));
	await getOrdenEntrega(id).refresh();
});

export const reabrirOrden = command(idSchema, async (id) => {
	const actor = await actorPreparacion();
	await db.transaction((tx) => reabrirOrdenTx(tx, id, actor));
	await getOrdenEntrega(id).refresh();
});

export const anularOrden = command(AnularSchema, async (datos) => {
	const { user, acceso } = await requireEntregas('edit');
	const puedeAnularEntregadas = await tienePermiso(user, 'entregas', 'delete');
	await db.transaction((tx) =>
		anularOrdenTx(tx, datos, { acceso, empleadoId: user.empleado_id, puedeAnularEntregadas })
	);
	await getOrdenEntrega(datos.id).refresh();
});
