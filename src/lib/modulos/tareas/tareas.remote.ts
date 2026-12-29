import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { and, asc, desc, eq, inArray, max, or, sql } from 'drizzle-orm';
import { command, form, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import { empleados, tareas, tareasComentarios, usuarios } from '#lib/server/db/schema/index.ts';
import { usuarioDeSesion, type UsuarioSesion } from '#lib/server/auth/permissions.ts';
import { notificar } from '#lib/modulos/notificaciones/notificaciones.server.ts';
import { EstadosTarea } from './tipos';
import { ComentarioSchema, FiltroTareasSchema, TareaSchema } from './tareas.schema';

async function usuarioActual() {
	const usuario = await usuarioDeSesion();
	if (!usuario) error(401, 'Sesión vencida');
	return usuario;
}

const visiblePara = (usuario: UsuarioSesion) =>
	or(
		eq(tareas.privada, false),
		eq(tareas.creada_por, usuario.id),
		usuario.empleado_id ? eq(tareas.asignado_a, usuario.empleado_id) : undefined
	);

async function tareaVisible(id: number, usuario: UsuarioSesion) {
	const [tarea] = await db
		.select({
			id: tareas.id,
			titulo: tareas.titulo,
			estado: tareas.estado,
			privada: tareas.privada,
			asignado_a: tareas.asignado_a,
			creada_por: tareas.creada_por
		})
		.from(tareas)
		.where(and(eq(tareas.id, id), visiblePara(usuario)));
	if (!tarea) error(404, 'Tarea no encontrada');
	return tarea;
}

const completadaEn = (estado: EstadosTarea) =>
	estado === EstadosTarea.COMPLETADA ? new Date() : null;

const fechaDe = (valor?: string) => (valor ? new Date(`${valor}T12:00:00`) : null);

const refrescar = () => {
	getTareas({}).refresh();
	getTareas({ archivadas: true }).refresh();
};

export const getTareas = query(FiltroTareasSchema, async ({ archivadas }) => {
	const usuario = await usuarioActual();
	return db
		.select({
			id: tareas.id,
			titulo: tareas.titulo,
			descripcion: tareas.descripcion,
			estado: tareas.estado,
			archivada: tareas.archivada,
			privada: tareas.privada,
			prioridad: tareas.prioridad,
			fecha_entrega: tareas.fecha_entrega,
			asignado_a: tareas.asignado_a,
			orden: tareas.orden,
			completada_at: tareas.completada_at,
			created_at: tareas.created_at,
			creada_por: usuarios.username,
			creada_por_id: tareas.creada_por,
			comentarios:
				sql<number>`(select count(*) from ${tareasComentarios} where ${tareasComentarios.tarea_id} = ${tareas.id})`.mapWith(
					Number
				),
			empleado: { id: empleados.id, nombre: empleados.nombre, apellido: empleados.apellido }
		})
		.from(tareas)
		.leftJoin(empleados, eq(tareas.asignado_a, empleados.id))
		.leftJoin(usuarios, eq(tareas.creada_por, usuarios.id))
		.where(and(eq(tareas.archivada, archivadas), visiblePara(usuario)))
		.orderBy(asc(tareas.orden), desc(tareas.id));
});

export type TareaListada = Awaited<ReturnType<typeof getTareas>>[number];

export const guardarTarea = form(TareaSchema, async ({ id, fecha_entrega, ...datos }) => {
	const usuario = await usuarioActual();
	const valores = {
		...datos,
		descripcion: datos.descripcion || null,
		asignado_a: datos.asignado_a ?? null,
		fecha_entrega: fechaDe(fecha_entrega)
	};

	await exigirExistentes(db, empleados, valores.asignado_a, 'Empleado no encontrado');

	let asignadoAnterior: number | null = null;
	if (id) {
		const actual = await tareaVisible(id, usuario);
		asignadoAnterior = actual.asignado_a;
		await db
			.update(tareas)
			.set({
				...valores,
				privada: actual.creada_por === usuario.id ? datos.privada : actual.privada,
				...(actual.estado !== datos.estado && { completada_at: completadaEn(datos.estado) })
			})
			.where(eq(tareas.id, id));
	} else {
		const [{ ultimo }] = await db.select({ ultimo: max(tareas.orden) }).from(tareas);
		const [creada] = await db
			.insert(tareas)
			.values({
				...valores,
				creada_por: usuario.id,
				completada_at: completadaEn(datos.estado),
				orden: (ultimo ?? -1) + 1
			})
			.returning({ id: tareas.id });
		id = creada.id;
	}

	if (valores.asignado_a && valores.asignado_a !== asignadoAnterior) {
		await notificar(
			{ empleados: [valores.asignado_a] },
			{
				modulo: 'tarea',
				titulo: 'Te asignaron una tarea',
				mensaje: datos.titulo,
				link: '/tareas'
			},
			{ actor: usuario.id }
		);
	}

	getTareas({}).refresh();
	return { id };
});

export const moverTarea = command(
	v.object({ id: v.number(), estado: v.enum(EstadosTarea) }),
	async ({ id, estado }) => {
		const usuario = await usuarioActual();
		const tarea = await tareaVisible(id, usuario);
		await db
			.update(tareas)
			.set({ estado, completada_at: completadaEn(estado) })
			.where(eq(tareas.id, id));
		if (estado === EstadosTarea.COMPLETADA) {
			await notificar(
				{ usuarios: [tarea.creada_por] },
				{
					modulo: 'tarea',
					titulo: `${usuario.empleado?.nombre ?? usuario.username} completó una tarea`,
					mensaje: tarea.titulo,
					link: '/tareas'
				},
				{ actor: usuario.id }
			);
		}
		getTareas({}).refresh();
	}
);

export const reordenarTareas = command(
	v.array(v.object({ id: v.number(), orden: v.number() })),
	async (orden) => {
		const usuario = await usuarioActual();
		if (!orden.length) return;
		const permitidas = await db
			.select({ id: tareas.id })
			.from(tareas)
			.where(
				and(
					inArray(
						tareas.id,
						orden.map((o) => o.id)
					),
					visiblePara(usuario)
				)
			);
		const ids = new Set(permitidas.map((t) => t.id));
		await db.transaction(async (tx) => {
			for (const { id, orden: posicion } of orden) {
				if (ids.has(id)) await tx.update(tareas).set({ orden: posicion }).where(eq(tareas.id, id));
			}
		});
		getTareas({}).refresh();
	}
);

export const archivarTarea = command(
	v.object({ id: v.number(), archivada: v.boolean() }),
	async ({ id, archivada }) => {
		const usuario = await usuarioActual();
		await tareaVisible(id, usuario);
		await db.update(tareas).set({ archivada }).where(eq(tareas.id, id));
		refrescar();
	}
);

export const eliminarTarea = command(v.number(), async (id) => {
	const usuario = await usuarioActual();
	await tareaVisible(id, usuario);
	await db.delete(tareas).where(eq(tareas.id, id));
	refrescar();
});

export const getComentarios = query(v.number(), async (tareaId) => {
	const usuario = await usuarioActual();
	await tareaVisible(tareaId, usuario);
	return db
		.select({
			id: tareasComentarios.id,
			texto: tareasComentarios.texto,
			created_at: tareasComentarios.created_at,
			usuario_id: tareasComentarios.usuario_id,
			autor: usuarios.username,
			empleado: { nombre: empleados.nombre, apellido: empleados.apellido }
		})
		.from(tareasComentarios)
		.leftJoin(usuarios, eq(tareasComentarios.usuario_id, usuarios.id))
		.leftJoin(empleados, eq(usuarios.empleado_id, empleados.id))
		.where(eq(tareasComentarios.tarea_id, tareaId))
		.orderBy(asc(tareasComentarios.created_at), asc(tareasComentarios.id));
});

export type ComentarioTarea = Awaited<ReturnType<typeof getComentarios>>[number];

export const agregarComentario = command(ComentarioSchema, async ({ tarea_id, texto }) => {
	const usuario = await usuarioActual();
	const tarea = await tareaVisible(tarea_id, usuario);
	await db.insert(tareasComentarios).values({ tarea_id, texto, usuario_id: usuario.id });
	await notificar(
		{ usuarios: [tarea.creada_por], empleados: [tarea.asignado_a] },
		{
			modulo: 'tarea',
			titulo: `${usuario.empleado?.nombre ?? usuario.username} comentó una tarea`,
			mensaje: tarea.titulo,
			link: '/tareas'
		},
		{ actor: usuario.id }
	);
	getComentarios(tarea_id).refresh();
	refrescar();
});

export const eliminarComentario = command(v.number(), async (id) => {
	const usuario = await usuarioActual();
	const [comentario] = await db
		.select({ tarea_id: tareasComentarios.tarea_id, usuario_id: tareasComentarios.usuario_id })
		.from(tareasComentarios)
		.where(eq(tareasComentarios.id, id));
	if (!comentario) error(404, 'Comentario no encontrado');
	if (comentario.usuario_id !== usuario.id) error(403, 'Solo podés borrar tus comentarios');
	await db.delete(tareasComentarios).where(eq(tareasComentarios.id, id));
	getComentarios(comentario.tarea_id).refresh();
	refrescar();
});
