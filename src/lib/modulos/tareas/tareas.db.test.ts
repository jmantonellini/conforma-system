import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { comoSede, conBaseDePrueba, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa } from '#lib/server/db/prueba-datos.ts';
import type { Tx } from '#lib/server/db/index.ts';
import {
	empleados,
	notificaciones,
	sedes,
	tareas,
	tareasComentarios,
	usuarios
} from '#lib/server/db/schema/index.ts';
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
import { EstadosTarea, Prioridades } from './tipos';

const actor = ({ id, username, empleado_id }: typeof usuarios.$inferSelect) => ({
	id,
	username,
	empleado_id,
	empleado: null
});

async function crearPersona(tx: Tx) {
	const [empleado] = await tx
		.insert(empleados)
		.values({ nombre: 'Luis', apellido: 'Sol' })
		.returning();
	const [usuario] = await tx
		.insert(usuarios)
		.values({
			username: `persona-${crypto.randomUUID()}`,
			password_hash: '-',
			empleado_id: empleado.id
		})
		.returning();
	return actor(usuario);
}

const datos = (valores: { id?: number; asignado_a?: number; privada?: boolean } = {}) => ({
	titulo: 'Llamar',
	estado: EstadosTarea.PENDIENTE,
	prioridad: Prioridades.MEDIA,
	privada: false,
	...valores
});

const autor = (empresa: EmpresaDePrueba) => actor(empresa.usuario);

const leer = async (tx: Tx, id: number) =>
	(await tx.select().from(tareas).where(eq(tareas.id, id)))[0];

describe('tareas', () => {
	it('una tarea privada solo la ven y tocan quien la creó y quien la tiene asignada', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const creador = autor(empresa);
			const asignado = await crearPersona(tx);
			const tercero = await crearPersona(tx);
			const id = await guardarTareaTx(
				tx,
				creador,
				datos({ privada: true, asignado_a: asignado.empleado_id! })
			);

			for (const persona of [creador, asignado]) {
				expect(await listarTareasTx(tx, persona, false)).toHaveLength(1);
			}
			expect(await listarTareasTx(tx, tercero, false)).toEqual([]);
			for (const intento of [
				() => guardarTareaTx(tx, tercero, datos({ id })),
				() => moverTareaTx(tx, tercero, id, EstadosTarea.COMPLETADA),
				() => archivarTareaTx(tx, tercero, id, true),
				() => eliminarTareaTx(tx, tercero, id),
				() => listarComentariosTx(tx, tercero, id),
				() => agregarComentarioTx(tx, tercero, id, 'hola')
			]) {
				await expect(intento()).rejects.toMatchObject({ status: 404 });
			}
			await reordenarTareasTx(tx, tercero, [{ id, orden: 9 }]);
			expect(await leer(tx, id)).toMatchObject({ orden: 0, archivada: false, privada: true });
		}));

	it('solo quien la creó cambia la privacidad', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const creador = autor(empresa);
			const asignado = await crearPersona(tx);
			const asignado_a = asignado.empleado_id!;
			const id = await guardarTareaTx(tx, creador, datos({ privada: true, asignado_a }));

			await guardarTareaTx(tx, asignado, datos({ id, asignado_a, privada: false }));
			expect((await leer(tx, id)).privada).toBe(true);
			await guardarTareaTx(tx, creador, datos({ id, asignado_a, privada: false }));
			expect((await leer(tx, id)).privada).toBe(false);
		}));

	it('avisa al asignado una vez y al creador cuando otro la completa', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const creador = autor(empresa);
			const asignado = await crearPersona(tx);
			const asignado_a = asignado.empleado_id!;
			const id = await guardarTareaTx(tx, creador, datos({ asignado_a }));
			await guardarTareaTx(tx, creador, datos({ id, asignado_a }));
			await moverTareaTx(tx, asignado, id, EstadosTarea.COMPLETADA);

			const avisos = await tx.select().from(notificaciones);
			expect(avisos.map((a) => a.usuario_id).sort()).toEqual([creador.id, asignado.id].sort());
			expect((await leer(tx, id)).completada_at).toBeInstanceOf(Date);
		}));

	it('cada uno borra solo sus comentarios', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const creador = autor(empresa);
			const otro = await crearPersona(tx);
			const id = await guardarTareaTx(tx, creador, datos());
			await agregarComentarioTx(tx, creador, id, 'hola');
			const [comentario] = await listarComentariosTx(tx, otro, id);

			await expect(eliminarComentarioTx(tx, otro, comentario.id)).rejects.toMatchObject({
				status: 403
			});
			await expect(eliminarComentarioTx(tx, creador, comentario.id)).resolves.toBe(id);
			expect(await tx.select().from(tareasComentarios)).toEqual([]);
		}));

	it('rechaza empleados, tareas y comentarios de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const yo = autor(empresa);
			const { tarea, comentario } = await comoEmpresa(tx, ajena, empresa, async () => {
				const tarea = await guardarTareaTx(tx, autor(ajena), datos());
				await agregarComentarioTx(tx, autor(ajena), tarea, 'ajeno');
				const [{ id }] = await listarComentariosTx(tx, autor(ajena), tarea);
				return { tarea, comentario: id };
			});

			expect(await listarTareasTx(tx, yo, false)).toEqual([]);
			for (const intento of [
				() => guardarTareaTx(tx, yo, datos({ asignado_a: ajena.empleado.id })),
				() => guardarTareaTx(tx, yo, datos({ id: tarea })),
				() => eliminarTareaTx(tx, yo, tarea),
				() => agregarComentarioTx(tx, yo, tarea, 'hola'),
				() => eliminarComentarioTx(tx, yo, comentario)
			]) {
				await expect(intento()).rejects.toMatchObject({ status: 404 });
			}
		}));
});

describe('tareas por sede', () => {
	it('muestra las creadas por gente de la sede o asignadas a ella, y las propias', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const duenio = autor(empresa);
			const [venado, cordoba] = [await crearPersona(tx), await crearPersona(tx)];
			const nuevas = await tx
				.insert(sedes)
				.values([{ nombre: 'Venado' }, { nombre: 'Córdoba' }])
				.returning();
			for (const [i, persona] of [venado, cordoba].entries()) {
				await tx
					.update(empleados)
					.set({ sede_id: nuevas[i].id })
					.where(eq(empleados.id, persona.empleado_id!));
			}
			const deVenado = await guardarTareaTx(tx, venado, datos());
			const deCordoba = await guardarTareaTx(tx, cordoba, datos());
			const paraVenado = await guardarTareaTx(
				tx,
				duenio,
				datos({ asignado_a: venado.empleado_id! })
			);
			const suelta = await guardarTareaTx(tx, duenio, datos());
			const ids = async (persona: typeof venado) =>
				(await listarTareasTx(tx, persona, false)).map((t) => t.id).sort((a, b) => a - b);

			await comoSede(tx, nuevas[0].id, async () => {
				expect(await ids(venado)).toEqual([deVenado, paraVenado]);
				await expect(eliminarTareaTx(tx, venado, deCordoba)).rejects.toMatchObject({ status: 404 });
			});
			expect(await comoSede(tx, 0, () => ids(cordoba))).toEqual([deCordoba]);
			expect(await ids(duenio)).toEqual([deVenado, deCordoba, paraVenado, suelta]);
		}));
});
