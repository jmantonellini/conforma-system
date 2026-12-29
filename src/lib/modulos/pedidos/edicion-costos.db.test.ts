import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { crearInsumoDePrueba } from '#lib/server/db/prueba.ts';
import {
	conDb,
	crearEstado,
	crearLineaDePrueba,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import { insumos, lineas_pedido, pedido_insumos } from '#lib/server/db/schema/index.ts';
import { bloqueosLineasPedido, editarPedidoServicio, EdicionPedidoSchema } from './edicion.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function preparar(tx: Tx, contacto_id: number, usuarioId: number) {
	const estado = await crearEstado(tx, 'pendiente');
	const pedido = await crearPedidoDePrueba(tx, { contacto_id, estado_id: estado.id });
	const insumo = await crearInsumoDePrueba(tx, { costo_unitario: 100 });
	const encarecer = () =>
		tx.update(insumos).set({ costo_unitario: 120 }).where(eq(insumos.id, insumo.id));
	const editar = (...lineas: object[]) =>
		editarPedidoServicio(
			v.parse(EdicionPedidoSchema, {
				pedido_id: pedido.id,
				precio_total: 1000,
				observaciones: 'Cambio',
				lineas
			}),
			usuarioId
		);
	return { pedido, insumo, encarecer, editar };
}

it('editar un pedido conserva el costo guardado de sus insumos', () =>
	conDb(async ({ tx, empresa }) => {
		const { pedido, insumo, encarecer, editar } = await preparar(
			tx,
			empresa.cliente.id,
			empresa.usuario.id
		);
		const [guardado] = await tx
			.insert(pedido_insumos)
			.values({
				pedido_id: pedido.id,
				insumo_id: insumo.id,
				cantidad: 2,
				unidad: 'metro',
				costo_unitario: 100,
				precio_lista_unitario: 100,
				precio_unitario: 100
			})
			.returning();
		await encarecer();
		const linea = {
			ref: `insumo:${guardado.id}`,
			tipo: 'insumo',
			insumo_id: insumo.id,
			cantidad: 3,
			precio: 100,
			precio_lista: 100
		};
		const leer = async () => (await tx.select().from(pedido_insumos))[0];

		await editar(linea);
		expect(await leer()).toMatchObject({
			cantidad: 3,
			unidad: 'metro',
			costo_unitario: 100,
			precio_unitario: 100
		});

		await editar({ ...linea, precio: 110, precio_lista: 110, visible_cliente: false });
		expect(await leer()).toMatchObject({
			costo_unitario: 100,
			precio_lista_unitario: 110,
			precio_unitario: 0
		});

		await expect(editar({ ...linea, precio: 90, precio_lista: 90 })).rejects.toMatchObject({
			status: 400
		});

		const otro = await crearInsumoDePrueba(tx, { costo_unitario: 50 });
		await editar({ ...linea, insumo_id: otro.id });
		expect(await leer()).toMatchObject({ insumo_id: otro.id, costo_unitario: 50 });
	}));

it('editar un concepto solo recalcula el costo si cambia la composición', () =>
	conDb(async ({ tx, empresa }) => {
		const { pedido, insumo, encarecer, editar } = await preparar(
			tx,
			empresa.cliente.id,
			empresa.usuario.id
		);
		const snapshot = [
			{
				insumo_id: insumo.id,
				codigo: insumo.codigo,
				nombre: insumo.nombre,
				unidad: 'metro',
				cantidad: 2,
				costo_unitario: 100,
				subtotal: 200
			}
		];
		const guardada = await crearLineaDePrueba(tx, pedido.id, {
			es_personalizado: true,
			cantidad: 1,
			precio_unitario: 400,
			precio_lista_unitario: 400,
			costo_materiales: 200,
			insumos_snapshot: snapshot
		});
		await encarecer();
		const linea = {
			ref: `linea:${guardada.id}`,
			tipo: 'concepto',
			descripcion: 'Escape a medida',
			cantidad: 1,
			precio: 500,
			precio_lista: 500,
			insumos_asociados: [{ insumo_id: insumo.id, cantidad: 2 }]
		};
		const leer = async () =>
			(await tx.select().from(lineas_pedido).where(eq(lineas_pedido.id, guardada.id)))[0];

		await editar(linea);
		expect(await leer()).toMatchObject({
			descripcion_personalizada: 'Escape a medida',
			precio_unitario: 500,
			margen_porcentaje: 60,
			costo_materiales: 200,
			insumos_snapshot: snapshot
		});

		await editar({ ...linea, insumos_asociados: [{ insumo_id: insumo.id, cantidad: 3 }] });
		expect(await leer()).toMatchObject({ costo_materiales: 360 });
	}));

it('consulta los bloqueos de a uno sobre la transacción', async () => {
	let enCurso = 0;
	let maximo = 0;
	const consulta = {
		from: () => consulta,
		innerJoin: () => consulta,
		where: async () => {
			maximo = Math.max(maximo, ++enCurso);
			await Promise.resolve();
			enCurso--;
			return [];
		}
	};
	await bloqueosLineasPedido(1, { select: () => consulta } as unknown as Tx);
	expect(maximo).toBe(1);
});
