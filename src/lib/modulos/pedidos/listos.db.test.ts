import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import {
	conDb,
	crearEstado,
	crearLineaDePrueba,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import {
	envio_lineas,
	envios,
	estados,
	lineas_pedido,
	ordenes_fabricacion,
	pedidos,
	transportistas,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { listoDeLinea } from './envios.server';
import { getPedidosListado } from './pedidos.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

let serie = 0;

async function preparar(tx: Tx, contacto_id: number) {
	const estado = await crearEstado(tx, 'ingresado');
	const completado = await crearEstado(tx, 'completado');
	const cancelado = await crearEstado(tx, 'cancelado');
	const enCurso = await crearEstado(tx, 'en_produccion', 'fabricacion');
	const terminado = await crearEstado(tx, 'terminado', 'fabricacion', true);
	const [transportista] = await tx.insert(transportistas).values({ nombre: 'Flete' }).returning();

	const linea = async (
		cantidad: number,
		valores: Partial<typeof pedidos.$inferInsert> = {},
		deLinea: Partial<typeof lineas_pedido.$inferInsert> = {}
	) => {
		const pedido = await crearPedidoDePrueba(tx, {
			contacto_id,
			estado_id: estado.id,
			...valores
		});
		return crearLineaDePrueba(tx, pedido.id, { cantidad, ...deLinea });
	};
	const orden = async (linea_pedido_id: number) => {
		const [fila] = await tx
			.insert(ordenes_fabricacion)
			.values({ linea_pedido_id, nombre_trabajo: 'Orden', cantidad_total: 1 })
			.returning();
		return fila.id;
	};
	const unidades = async (
		terminadas: number,
		pendientes: number,
		destino: { linea_pedido_id?: number; orden_fabricacion_id?: number }
	) => {
		const lista = [
			...Array<number>(terminadas).fill(terminado.id),
			...Array<number>(pendientes).fill(enCurso.id)
		];
		await tx.insert(unidades_fabricacion).values(
			lista.map((estado_id) => ({
				numero_serie: `L-${++serie}`,
				descripcion: 'Unidad',
				estado_id,
				...destino
			}))
		);
	};
	const enviar = async (lineaEnviada: { id: number; pedido_id: number }, cantidad: number) => {
		const [envio] = await tx
			.insert(envios)
			.values({ pedido_id: lineaEnviada.pedido_id, transportista_id: transportista.id })
			.returning();
		await tx
			.insert(envio_lineas)
			.values({ envio_id: envio.id, linea_pedido_id: lineaEnviada.id, cantidad });
	};
	return { completado, cancelado, linea, orden, unidades, enviar };
}

describe('pedidos listos para enviar', () => {
	it('cuenta las unidades terminadas de la línea y de sus órdenes', () =>
		conDb(async ({ tx, empresa }) => {
			const { completado, cancelado, linea, orden, unidades, enviar } = await preparar(
				tx,
				empresa.cliente.id
			);
			const sinUnidades = await linea(3);
			const completadoSinUnidades = await linea(3, { estado_id: completado.id });
			const completadoPendiente = await linea(3, { estado_id: completado.id });
			await unidades(0, 2, { linea_pedido_id: completadoPendiente.id });
			const porLinea = await linea(3);
			await unidades(1, 2, { linea_pedido_id: porLinea.id });
			const porOrden = await linea(3);
			await unidades(2, 1, { orden_fabricacion_id: await orden(porOrden.id) });
			const mixta = await linea(5);
			await unidades(1, 0, { linea_pedido_id: mixta.id });
			const ordenMixta = await orden(mixta.id);
			await unidades(1, 1, { orden_fabricacion_id: ordenMixta });
			await unidades(1, 0, { linea_pedido_id: mixta.id, orden_fabricacion_id: ordenMixta });
			const reasignada = await linea(2);
			const destino = await linea(2);
			await unidades(2, 0, {
				linea_pedido_id: destino.id,
				orden_fabricacion_id: await orden(reasignada.id)
			});
			const deMas = await linea(1);
			await unidades(3, 0, { linea_pedido_id: deMas.id });
			const parcial = await linea(3);
			await unidades(2, 1, { linea_pedido_id: parcial.id });
			await enviar(parcial, 1);
			const enviada = await linea(3);
			await unidades(2, 1, { linea_pedido_id: enviada.id });
			await enviar(enviada, 2);
			const anulado = await linea(1, { estado_id: cancelado.id });
			await unidades(1, 0, { linea_pedido_id: anulado.id });
			const retenido = await linea(1, { envio_retenido_motivo: 'Falta pago' });
			await unidades(1, 0, { linea_pedido_id: retenido.id });
			const flete = await linea(1, {}, { es_flete_recepcion: true });
			await unidades(1, 0, { linea_pedido_id: flete.id });

			const listos = await tx
				.select({
					id: lineas_pedido.id,
					listo: listoDeLinea(sql`${estados.slug} = 'completado'`)
				})
				.from(lineas_pedido)
				.innerJoin(pedidos, eq(pedidos.id, lineas_pedido.pedido_id))
				.innerJoin(estados, eq(estados.id, pedidos.estado_id))
				.orderBy(lineas_pedido.id);
			expect(listos.map((l) => [l.id, l.listo])).toEqual([
				[sinUnidades.id, 0],
				[completadoSinUnidades.id, 3],
				[completadoPendiente.id, 0],
				[porLinea.id, 1],
				[porOrden.id, 2],
				[mixta.id, 3],
				[reasignada.id, 0],
				[destino.id, 2],
				[deMas.id, 1],
				[parcial.id, 2],
				[enviada.id, 2],
				[anulado.id, 1],
				[retenido.id, 1],
				[flete.id, 1]
			]);

			const listado = await getPedidosListado({ entrega: 'listos', limit: 100 });
			const esperados = [completadoSinUnidades, porLinea, porOrden, mixta, destino, deMas, parcial];
			expect(listado.data.map((p) => p.id).sort((a, b) => a - b)).toEqual(
				esperados.map((l) => l.pedido_id)
			);
			expect(listado.data.every((p) => p.listo_para_enviar)).toBe(true);
			expect(listado.total).toBe(esperados.length);
		}));
});
