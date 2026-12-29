import * as v from 'valibot';
import { command, form, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requireUsuario } from '#lib/server/auth/permissions.ts';
import { EstadosTarea } from './tipos';
import { ComentarioSchema, FiltroTareasSchema, TareaSchema } from './tareas.schema';
import {
	agregarComentarioTx,
	archivarTareaTx,
	eliminarComentarioTx,
	eliminarTareaTx,
	guardarTareaTx,
	listarComentariosTx,
	listarTareasTx,
	moverTareaTx,
	reordenarTareasTx
} from './tareas.server';

const refrescar = () => {
	getTareas({}).refresh();
	getTareas({ archivadas: true }).refresh();
};

export const getTareas = query(FiltroTareasSchema, async ({ archivadas }) => {
	const usuario = await requireUsuario();
	return listarTareasTx(db, usuario, archivadas);
});

export type TareaListada = Awaited<ReturnType<typeof getTareas>>[number];

export const guardarTarea = form(TareaSchema, async (datos) => {
	const usuario = await requireUsuario();
	const id = await guardarTareaTx(db, usuario, datos);
	getTareas({}).refresh();
	return { id };
});

export const moverTarea = command(
	v.object({ id: v.number(), estado: v.enum(EstadosTarea) }),
	async ({ id, estado }) => {
		const usuario = await requireUsuario();
		await moverTareaTx(db, usuario, id, estado);
		getTareas({}).refresh();
	}
);

export const reordenarTareas = command(
	v.array(v.object({ id: v.number(), orden: v.number() })),
	async (orden) => {
		const usuario = await requireUsuario();
		if (!orden.length) return;
		await db.transaction((tx) => reordenarTareasTx(tx, usuario, orden));
		getTareas({}).refresh();
	}
);

export const archivarTarea = command(
	v.object({ id: v.number(), archivada: v.boolean() }),
	async ({ id, archivada }) => {
		const usuario = await requireUsuario();
		await archivarTareaTx(db, usuario, id, archivada);
		refrescar();
	}
);

export const eliminarTarea = command(v.number(), async (id) => {
	const usuario = await requireUsuario();
	await eliminarTareaTx(db, usuario, id);
	refrescar();
});

export const getComentarios = query(v.number(), async (tareaId) => {
	const usuario = await requireUsuario();
	return listarComentariosTx(db, usuario, tareaId);
});

export const agregarComentario = command(ComentarioSchema, async ({ tarea_id, texto }) => {
	const usuario = await requireUsuario();
	await agregarComentarioTx(db, usuario, tarea_id, texto);
	getComentarios(tarea_id).refresh();
	refrescar();
});

export const eliminarComentario = command(v.number(), async (id) => {
	const usuario = await requireUsuario();
	const tareaId = await eliminarComentarioTx(db, usuario, id);
	getComentarios(tareaId).refresh();
	refrescar();
});
