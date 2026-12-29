import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { crearInsumoDePrueba, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	conDb,
	crearEstado,
	crearLineaDePrueba,
	crearPedidoDePrueba,
	crearProductoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import {
	estados,
	movimientos_stock,
	ordenes_fabricacion,
	pedidos,
	transiciones_estado,
	ubicaciones_stock,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { registrarLoteConsumoTx } from '#lib/modulos/insumos/consumo.server.ts';
import { registrarMovimientoInsumoTx } from '#lib/modulos/insumos/inventario.server.ts';
import { cambiarEstadoUnidadTx, exigirOrdenEliminableTx } from './unidades.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function preparar(tx: Tx, empresa: EmpresaDePrueba, paraStock = false) {
	const preparando = await crearEstado(tx, 'preparando_material', 'fabricacion');
	const enProduccion = await crearEstado(tx, 'en_produccion', 'fabricacion');
	const terminado = await crearEstado(tx, 'terminado', 'fabricacion', true);
	await tx.insert(transiciones_estado).values([
		{ estado_origen_id: preparando.id, estado_destino_id: enProduccion.id },
		{ estado_origen_id: enProduccion.id, estado_destino_id: terminado.id }
	]);
	const pendiente = await crearEstado(tx, 'pendiente');
	await crearEstado(tx, 'preparando_material');
	await crearEstado(tx, 'en_produccion');
	await crearEstado(tx, 'completado');
	await crearEstado(tx, 'entregado', 'pedido', true);
	const producto = await crearProductoDePrueba(tx);
	const pedido = await crearPedidoDePrueba(tx, {
		contacto_id: empresa.cliente.id,
		estado_id: pendiente.id
	});
	const linea = await crearLineaDePrueba(tx, pedido.id, {
		cantidad: 1,
		producto_id: producto.id
	});
	const [orden] = await tx
		.insert(ordenes_fabricacion)
		.values({
			nombre_trabajo: 'Trabajo',
			cantidad_total: 1,
			es_para_stock: paraStock,
			producto_id: paraStock ? producto.id : null,
			linea_pedido_id: paraStock ? null : linea.id
		})
		.returning();
	const [unidad] = await tx
		.insert(unidades_fabricacion)
		.values({
			orden_fabricacion_id: orden.id,
			linea_pedido_id: paraStock ? null : linea.id,
			numero_serie: `${orden.id}-001`,
			estado_id: preparando.id
		})
		.returning();
	const mover = (destinoId: number | null, reapertura = false, unidadId = unidad.id) =>
		cambiarEstadoUnidadTx(tx, {
			unidadId,
			destinoId,
			reapertura,
			comentario: reapertura ? 'Falla' : undefined,
			usuarioId: empresa.usuario.id
		});
	const estadoPedido = async () => {
		const [fila] = await tx
			.select({ slug: estados.slug })
			.from(pedidos)
			.innerJoin(estados, eq(estados.id, pedidos.estado_id))
			.where(eq(pedidos.id, pedido.id));
		return fila.slug;
	};
	const ponerPedido = async (slug: string) => {
		const [estado] = await tx.select().from(estados).where(eq(estados.slug, slug));
		await tx.update(pedidos).set({ estado_id: estado.id }).where(eq(pedidos.id, pedido.id));
	};
	return { enProduccion, terminado, orden, unidad, mover, estadoPedido, ponerPedido };
}

describe('estados de las unidades', () => {
	it('arrastra el pedido y lo reabre al reabrir la unidad', () =>
		conDb(async ({ tx, empresa }) => {
			const { enProduccion, terminado, mover, estadoPedido } = await preparar(tx, empresa);
			await expect(mover(terminado.id)).rejects.toMatchObject({ status: 409 });
			await expect(mover(null, true)).rejects.toMatchObject({ status: 409 });
			await mover(enProduccion.id);
			expect(await estadoPedido()).toBe('en_produccion');
			await mover(terminado.id);
			expect(await estadoPedido()).toBe('completado');
			await mover(null, true);
			expect(await estadoPedido()).toBe('en_produccion');
		}));

	it('no reabre la unidad de un pedido entregado', () =>
		conDb(async ({ tx, empresa }) => {
			const { enProduccion, terminado, mover, ponerPedido } = await preparar(tx, empresa);
			await mover(enProduccion.id);
			await mover(terminado.id);
			await ponerPedido('entregado');
			await expect(mover(null, true)).rejects.toMatchObject({ status: 409 });
		}));

	it('lo fabricado para stock ingresa una vez y ya no se reabre', () =>
		conDb(async ({ tx, empresa }) => {
			const { enProduccion, terminado, mover } = await preparar(tx, empresa, true);
			await tx.insert(ubicaciones_stock).values({ tipo: 'deposito', nombre: 'Central' });
			await mover(enProduccion.id);
			await mover(terminado.id);
			expect(await tx.select().from(movimientos_stock)).toHaveLength(1);
			await expect(mover(null, true)).rejects.toMatchObject({ status: 409 });
		}));

	it('no toca unidades de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const otra = await comoEmpresa(tx, ajena, empresa, () => preparar(tx, ajena));
			const { enProduccion, mover } = await preparar(tx, empresa);
			await expect(mover(enProduccion.id, false, otra.unidad.id)).rejects.toMatchObject({
				status: 404
			});
		}));
});

describe('eliminar una orden de fabricación', () => {
	it('no se puede con unidades terminadas', () =>
		conDb(async ({ tx, empresa }) => {
			const { enProduccion, terminado, orden, mover } = await preparar(tx, empresa);
			await exigirOrdenEliminableTx(tx, orden.id);
			await mover(enProduccion.id);
			await mover(terminado.id);
			await expect(exigirOrdenEliminableTx(tx, orden.id)).rejects.toMatchObject({ status: 409 });
		}));

	it('avisa con un error claro si la orden ya consumió insumos', () =>
		conDb(async ({ tx, empresa }) => {
			const { orden } = await preparar(tx, empresa);
			const insumo = await crearInsumoDePrueba(tx);
			await registrarMovimientoInsumoTx(tx, {
				insumo_id: insumo.id,
				tipo: 'ingreso',
				cantidad: 1,
				empleado_id: empresa.empleado.id,
				usuario_id: empresa.usuario.id,
				motivo: 'Prueba'
			});
			await registrarLoteConsumoTx(tx, {
				empleado_id: empresa.empleado.id,
				orden_fabricacion_id: orden.id,
				motivo: 'Prueba',
				items: [{ insumo_id: insumo.id, cantidad: 1 }],
				usuarioId: empresa.usuario.id
			});
			await expect(exigirOrdenEliminableTx(tx, orden.id)).rejects.toMatchObject({ status: 409 });
		}));
});
