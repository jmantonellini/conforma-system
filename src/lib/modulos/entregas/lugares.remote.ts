import * as v from 'valibot';
import { command, query, requested } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { direction } from '#lib/server/listados.ts';
import { listarContactosCliente } from '#lib/modulos/contactos/contactos.server.ts';
import { requireEntregas } from './acceso.server';
import { ESTADOS_LUGAR, ORDEN_LUGARES } from './filtros';
import { LugarSchema } from './lugares.schema';
import {
	eliminarLugarTx,
	guardarLugarTx,
	listarLugares,
	listarSupervisores
} from './lugares.server';
import { topeVisible } from './tope';
import { topesDeLugares } from './tope.server';

const id = v.pipe(v.number(), v.integer(), v.minValue(1));

export const getLugares = query(
	v.object({
		search: v.optional(v.string()),
		estado: v.optional(v.picklist(ESTADOS_LUGAR)),
		depositos: v.optional(v.array(id)),
		responsables: v.optional(v.array(id)),
		sort: v.optional(v.picklist(ORDEN_LUGARES)),
		direction,
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
	}),
	async (filtros) => {
		const { user, acceso } = await requireEntregas('view');
		const importes = await puedeVerImportes(user, 'insumos');
		const lugares = await listarLugares(filtros, acceso);
		const topes = await topesDeLugares(lugares.data.map((lugar) => lugar.id));
		return {
			...lugares,
			importes,
			data: lugares.data.map((lugar) => {
				const tope = topes.get(lugar.id);
				return { ...lugar, tope: tope ? topeVisible(tope, importes) : null };
			})
		};
	}
);

export const getSupervisores = query(async () => {
	await requirePermission('entregas', 'view');
	return listarSupervisores();
});

export const buscarClientesLugar = query(v.string(), async (search) => {
	await requirePermission('entregas', 'view');
	const { data } = await listarContactosCliente({ search, limit: 50 });
	return data.map(({ id, razon_social, cuit }) => ({ id, razon_social, cuit }));
});

export const guardarLugar = command(LugarSchema, async (datos) => {
	const user = await requirePermission('entregas', 'todos');
	await requirePermission('entregas', datos.id ? 'edit' : 'create');
	const importes = await puedeVerImportes(user, 'insumos');
	await db.transaction((tx) =>
		guardarLugarTx(tx, importes ? datos : { ...datos, tope_mensual: undefined })
	);
	await requested(getLugares, 5).refreshAll();
	return { success: true };
});

export const eliminarLugar = command(id, async (lugarId) => {
	await requirePermission('entregas', 'todos');
	await requirePermission('entregas', 'delete');
	await db.transaction((tx) => eliminarLugarTx(tx, lugarId));
	await requested(getLugares, 5).refreshAll();
	return { success: true };
});
