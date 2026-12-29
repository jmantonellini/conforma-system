import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { historialAuditoria } from '#lib/server/auditoria.ts';
import { requireAlguno, tienePermiso } from '#lib/server/auth/permissions.ts';
import { direction } from '#lib/server/listados.ts';
import { depositosActivos } from '#lib/modulos/insumos/depositos.server.ts';
import { requireEntregas } from './acceso.server';
import {
	anularOrdenTx,
	cargarOrdenTx,
	entregarOrdenTx,
	prepararOrdenTx,
	reabrirOrdenTx
} from './circuito.server';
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
	EntregarSchema,
	OrdenEntregaSchema,
	PrepararSchema,
	idSchema
} from './ordenes.schema';
import { eliminarOrdenEntregaTx, guardarOrdenEntregaTx } from './ordenes.server';
import { ESTADOS_ENTREGA, ORDEN_ORDENES_ENTREGA } from './tipos';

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
	const { acceso } = await requireEntregas('view');
	const orden = await obtenerOrdenEntrega(id, acceso);
	return { ...orden, historial: await historialAuditoria('orden_entrega', [id]) };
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

export const entregarOrden = command(EntregarSchema, async (datos) => {
	const user = await requireAlguno([
		['entregas', 'edit'],
		['entregas', 'preparar']
	]);
	const { acceso } = await requireEntregas('view');
	await db.transaction((tx) =>
		entregarOrdenTx(tx, datos, { acceso, empleadoId: user.empleado_id })
	);
	await getOrdenEntrega(datos.id).refresh();
});

export const anularOrden = command(AnularSchema, async (datos) => {
	const { user, acceso } = await requireEntregas('edit');
	const puedeAnularEntregadas = await tienePermiso(user, 'entregas', 'delete');
	await db.transaction((tx) =>
		anularOrdenTx(tx, datos, { acceso, empleadoId: user.empleado_id, puedeAnularEntregadas })
	);
	await getOrdenEntrega(datos.id).refresh();
});
