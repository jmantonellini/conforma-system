import { error } from '@sveltejs/kit';
import { and, asc, desc, eq, inArray, max, or, sql } from 'drizzle-orm';
import type * as v from 'valibot';
import type { Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { empleados, tareas, tareasComentarios, usuarios } from '#lib/server/db/schema/index.ts';
import type { UsuarioSesion } from '#lib/server/auth/permissions.ts';
import { notificar } from '#lib/modulos/notificaciones/notificaciones.server.ts';
import { EstadosTarea } from './tipos';
import type { TareaSchema } from './tareas.schema';

type Actor = Pick<UsuarioSesion, 'id' | 'username' | 'empleado_id' | 'empleado'>;

const deLaSede = sql`(
	(select sede_actual()) is null
	or ${tareas.asignado_a} in (select e.id from empleados e where e.sede_id = (select sede_actual()))
	or ${tareas.creada_por} in (
		select u.id from usuarios u
		join empleados e on e.id = u.empleado_id
		where e.sede_id = (select sede_actual())
	)
)`;

const visiblePara = (usuario: Actor) =>
	or(
		and(eq(tareas.privada, false), deLaSede),
		eq(tareas.creada_por, usuario.id),
		usuario.empleado_id ? eq(tareas.asignado_a, usuario.empleado_id) : undefined
	);

const completadaEn = (estado: EstadosTarea) =>
	estado === EstadosTarea.COMPLETADA ? new Date() : null;

const fechaDe = (valor?: string) => (valor ? new Date(`${valor}T12:00:00`) : null);

const nombreDe = (usuario: Actor) => usuario.empleado?.nombre ?? usuario.username;

const avisoDeTarea = (titulo: string, mensaje: string) => ({
	modulo: 'tarea' as const,
	titulo,
	mensaje,
	link: '/tareas'
});

async function tareaVisibleTx(tx: Ejecutor, usuario: Actor, id: number) {
	const [tarea] = await tx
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

export function listarTareasTx(tx: Ejecutor, usuario: Actor, archivadas: boolean) {
	return tx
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
}

export async function guardarTareaTx(
	tx: Ejecutor,
	usuario: Actor,
	{ id, fecha_entrega, ...datos }: v.InferOutput<typeof TareaSchema>
) {
	const valores = {
		...datos,
		descripcion: datos.descripcion || null,
		asignado_a: datos.asignado_a ?? null,
		fecha_entrega: fechaDe(fecha_entrega)
	};

	await exigirExistentes(tx, empleados, valores.asignado_a, 'Empleado no encontrado');

	let asignadoAnterior: number | null = null;
	if (id) {
		const actual = await tareaVisibleTx(tx, usuario, id);
		asignadoAnterior = actual.asignado_a;
		await tx
			.update(tareas)
			.set({
				...valores,
				privada: actual.creada_por === usuario.id ? datos.privada : actual.privada,
				...(actual.estado !== datos.estado && { completada_at: completadaEn(datos.estado) })
			})
			.where(eq(tareas.id, id));
	} else {
		const [{ ultimo }] = await tx.select({ ultimo: max(tareas.orden) }).from(tareas);
		const [creada] = await tx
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
			avisoDeTarea('Te asignaron una tarea', datos.titulo),
			{ actor: usuario.id, ejecutor: tx }
		);
	}

	return id;
}

export async function moverTareaTx(tx: Ejecutor, usuario: Actor, id: number, estado: EstadosTarea) {
	const tarea = await tareaVisibleTx(tx, usuario, id);
	await tx
		.update(tareas)
		.set({ estado, completada_at: completadaEn(estado) })
		.where(eq(tareas.id, id));
	if (estado === EstadosTarea.COMPLETADA) {
		await notificar(
			{ usuarios: [tarea.creada_por] },
			avisoDeTarea(`${nombreDe(usuario)} completó una tarea`, tarea.titulo),
			{ actor: usuario.id, ejecutor: tx }
		);
	}
}

export async function reordenarTareasTx(
	tx: Tx,
	usuario: Actor,
	orden: { id: number; orden: number }[]
) {
	const permitidas = await tx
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
	for (const { id, orden: posicion } of orden) {
		if (ids.has(id)) await tx.update(tareas).set({ orden: posicion }).where(eq(tareas.id, id));
	}
}

export async function archivarTareaTx(
	tx: Ejecutor,
	usuario: Actor,
	id: number,
	archivada: boolean
) {
	await tareaVisibleTx(tx, usuario, id);
	await tx.update(tareas).set({ archivada }).where(eq(tareas.id, id));
}

export async function eliminarTareaTx(tx: Ejecutor, usuario: Actor, id: number) {
	await tareaVisibleTx(tx, usuario, id);
	await tx.delete(tareas).where(eq(tareas.id, id));
}

export async function listarComentariosTx(tx: Ejecutor, usuario: Actor, tareaId: number) {
	await tareaVisibleTx(tx, usuario, tareaId);
	return tx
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
}

export async function agregarComentarioTx(
	tx: Ejecutor,
	usuario: Actor,
	tarea_id: number,
	texto: string
) {
	const tarea = await tareaVisibleTx(tx, usuario, tarea_id);
	await tx.insert(tareasComentarios).values({ tarea_id, texto, usuario_id: usuario.id });
	await notificar(
		{ usuarios: [tarea.creada_por], empleados: [tarea.asignado_a] },
		avisoDeTarea(`${nombreDe(usuario)} comentó una tarea`, tarea.titulo),
		{ actor: usuario.id, ejecutor: tx }
	);
}

export async function eliminarComentarioTx(tx: Ejecutor, usuario: Actor, id: number) {
	const [comentario] = await tx
		.select({ tarea_id: tareasComentarios.tarea_id, usuario_id: tareasComentarios.usuario_id })
		.from(tareasComentarios)
		.where(eq(tareasComentarios.id, id));
	if (!comentario) error(404, 'Comentario no encontrado');
	if (comentario.usuario_id !== usuario.id) error(403, 'Solo podés borrar tus comentarios');
	await tx.delete(tareasComentarios).where(eq(tareasComentarios.id, id));
	return comentario.tarea_id;
}
