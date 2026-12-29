import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import {
	conDb,
	crearEstado,
	crearLineaDePrueba,
	crearPedidoDePrueba,
	crearProductoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import {
	envio_lineas,
	envios,
	estados,
	lineas_pedido,
	ordenes_fabricacion,
	pedidos,
	reservas_stock,
	transportistas,
	ubicaciones_stock,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { despacharPedidoTx } from '#lib/modulos/pedidos/despacho.server.ts';
import { editarPedidoServicio, EdicionPedidoSchema } from '#lib/modulos/pedidos/edicion.server.ts';
import { completarPedidoSiTermino } from './completar.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

let serie = 0;

async function preparar(tx: Tx, contacto_id: number, usuarioId: number) {
	const enProduccion = await crearEstado(tx, 'en_produccion');
	await crearEstado(tx, 'completado');
	const terminado = await crearEstado(tx, 'terminado', 'fabricacion', true);
	const producto = await crearProductoDePrueba(tx);
	const pedido = await crearPedidoDePrueba(tx, { contacto_id, estado_id: enProduccion.id });

	const linea = (valores: Partial<typeof lineas_pedido.$inferInsert> = {}) =>
		crearLineaDePrueba(tx, pedido.id, { cantidad: 1, producto_id: producto.id, ...valores });
	const fabricar = async (...lineas: { id: number }[]) => {
		const [orden] = await tx
			.insert(ordenes_fabricacion)
			.values({
				linea_pedido_id: lineas[0].id,
				nombre_trabajo: 'Orden',
				cantidad_total: lineas.length
			})
			.returning();
		await tx.insert(unidades_fabricacion).values(
			lineas.map(({ id }) => ({
				orden_fabricacion_id: orden.id,
				linea_pedido_id: id,
				numero_serie: `C-${++serie}`,
				estado_id: terminado.id
			}))
		);
		await completarPedidoSiTermino(tx, orden.id, usuarioId);
	};
	const estado = async () => {
		const [fila] = await tx
			.select({ slug: estados.slug })
			.from(pedidos)
			.innerJoin(estados, eq(estados.id, pedidos.estado_id))
			.where(eq(pedidos.id, pedido.id));
		return fila.slug;
	};
	return { pedido, linea, fabricar, estado };
}

it('no completa el pedido mientras quede un producto sin orden', () =>
	conDb(async ({ tx, empresa }) => {
		const { linea, fabricar, estado } = await preparar(tx, empresa.cliente.id, empresa.usuario.id);
		const primera = await linea();
		const segunda = await linea();
		await fabricar(primera);
		expect(await estado()).toBe('en_produccion');
		await fabricar(segunda);
		expect(await estado()).toBe('completado');
	}));

it('una reserva liberada no cuenta como stock', () =>
	conDb(async ({ tx, empresa }) => {
		const { linea, fabricar, estado } = await preparar(tx, empresa.cliente.id, empresa.usuario.id);
		const [ubicacion] = await tx
			.insert(ubicaciones_stock)
			.values({ tipo: 'deposito', nombre: 'Central' })
			.returning();
		const primera = await linea();
		const liberada = await linea();
		await tx.insert(reservas_stock).values({
			linea_pedido_id: liberada.id,
			ubicacion_stock_id: ubicacion.id,
			cantidad: 1,
			estado: 'liberada'
		});
		await fabricar(primera);
		expect(await estado()).toBe('en_produccion');
	}));

it('completa aunque haya líneas que no necesitan orden', () =>
	conDb(async ({ tx, empresa }) => {
		const { pedido, linea, fabricar, estado } = await preparar(
			tx,
			empresa.cliente.id,
			empresa.usuario.id
		);
		const [ubicacion] = await tx
			.insert(ubicaciones_stock)
			.values({ tipo: 'deposito', nombre: 'Central' })
			.returning();
		const primera = await linea();
		const mismaOrden = await linea();
		await linea({ producto_id: null, es_personalizado: true });
		await linea({ es_flete_recepcion: true });
		for (const estadoReserva of ['reservada', 'consumida'] as const) {
			const { id } = await linea();
			await tx.insert(reservas_stock).values({
				linea_pedido_id: id,
				ubicacion_stock_id: ubicacion.id,
				cantidad: 1,
				estado: estadoReserva
			});
		}
		const enviada = await linea();
		const [transportista] = await tx.insert(transportistas).values({ nombre: 'Flete' }).returning();
		const [envio] = await tx
			.insert(envios)
			.values({ pedido_id: pedido.id, transportista_id: transportista.id })
			.returning();
		await tx
			.insert(envio_lineas)
			.values({ envio_id: envio.id, linea_pedido_id: enviada.id, cantidad: 1 });

		await fabricar(primera, mismaOrden);
		expect(await estado()).toBe('completado');
	}));

it('se completa al quitar la línea que no tenía orden', () =>
	conDb(async ({ tx, empresa }) => {
		const { pedido, linea, fabricar, estado } = await preparar(
			tx,
			empresa.cliente.id,
			empresa.usuario.id
		);
		const quedarse = async (...lineas: (typeof lineas_pedido.$inferSelect)[]) =>
			editarPedidoServicio(
				v.parse(EdicionPedidoSchema, {
					pedido_id: pedido.id,
					precio_total: 100,
					lineas: lineas.map(({ id, producto_id, cantidad }) => ({
						tipo: 'producto',
						ref: `linea:${id}`,
						producto_id: String(producto_id),
						cantidad,
						precio: 100
					}))
				}),
				empresa.usuario.id
			);
		const primera = await linea();
		const sobrante = await linea();
		await linea();
		await quedarse(primera, sobrante);
		expect(await estado()).toBe('en_produccion');
		await fabricar(primera);
		expect(await estado()).toBe('en_produccion');
		await quedarse(primera);
		expect(await estado()).toBe('completado');
	}));

it('se completa al despachar desde stock lo que faltaba, si algo se fabricó', () =>
	conDb(async ({ tx, empresa }) => {
		const { pedido, linea, fabricar, estado } = await preparar(
			tx,
			empresa.cliente.id,
			empresa.usuario.id
		);
		const [transportista] = await tx.insert(transportistas).values({ nombre: 'Flete' }).returning();
		const despachar = ({ id }: { id: number }) =>
			despacharPedidoTx(
				tx,
				{
					pedido_id: pedido.id,
					transportista_id: transportista.id,
					cantidad_bultos: 1,
					lineas: [{ linea_pedido_id: id, cantidad: 1 }]
				},
				empresa.usuario.id
			);
		await despachar(await linea());
		expect(await estado()).toBe('en_produccion');
		const fabricada = await linea();
		const deStock = await linea();
		await fabricar(fabricada);
		expect(await estado()).toBe('en_produccion');
		await despachar(deStock);
		expect(await estado()).toBe('completado');
	}));
