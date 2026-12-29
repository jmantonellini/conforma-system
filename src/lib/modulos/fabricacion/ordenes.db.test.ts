import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import type { EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	conDb,
	crearEstado,
	crearLineaDePrueba,
	crearPedidoDePrueba,
	crearProductoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import { ordenes_fabricacion, unidades_fabricacion } from '#lib/server/db/schema/index.ts';
import { detalleOrden, historialDeUnidades, listarUnidades } from './consultas.server';
import {
	crearOrdenTx,
	eliminarOrdenServicio,
	estadoAnteriorAPausa,
	numerarUnidadesTx,
	reordenarOrdenesTx
} from './ordenes.server';
import { trabajosPendientes } from './pendientes.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function preparar(tx: Tx, empresa: EmpresaDePrueba) {
	const inicial = await crearEstado(tx, 'preparando_material', 'fabricacion');
	const pendiente = await crearEstado(tx, 'pendiente');
	await crearEstado(tx, 'preparando_material');
	const producto = await crearProductoDePrueba(tx);
	const pedido = await crearPedidoDePrueba(tx, {
		contacto_id: empresa.cliente.id,
		estado_id: pendiente.id
	});
	const linea = await crearLineaDePrueba(tx, pedido.id, {
		cantidad: 2,
		producto_id: producto.id
	});
	const datos = {
		origen: 'pedido' as const,
		linea_pedido_id: linea.id,
		lineas_adicionales: [],
		nombre_trabajo: 'Trabajo',
		cantidad_total: 2,
		prioridad: 0,
		numerar: false
	};
	const crear = (cambios: Partial<Parameters<typeof crearOrdenTx>[1]> = {}) =>
		crearOrdenTx(
			tx,
			{ ...datos, ...cambios },
			{ usuarioId: empresa.usuario.id, estadoInicialId: inicial.id }
		);
	return { inicial, producto, linea, crear };
}

describe('órdenes de fabricación', () => {
	it('crea las unidades, las numera y no repite la línea', () =>
		conDb(async ({ tx, empresa }) => {
			const { crear } = await preparar(tx, empresa);
			const [orden, unidades] = await crear();
			expect(unidades.map((unidad) => unidad.numero_serie)).toEqual([
				`${orden.id}-001`,
				`${orden.id}-002`
			]);
			expect(await numerarUnidadesTx(tx, orden.id, empresa.usuario.id)).toEqual([1, 2]);
			await expect(numerarUnidadesTx(tx, orden.id, empresa.usuario.id)).rejects.toMatchObject({
				status: 409
			});
			await expect(crear()).rejects.toMatchObject({ status: 409 });
			expect((await detalleOrden(orden.id, false)).unidades).toHaveLength(2);
			expect(await historialDeUnidades(orden.id)).toHaveLength(1);
			expect((await listarUnidades({ page: 1, limit: 10 }, false)).total).toBe(2);
			expect(await trabajosPendientes()).toMatchObject([{ orden: orden.id }]);
		}));

	it('rechaza ids de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const otra = await comoEmpresa(tx, ajena, empresa, async () => {
				const datos = await preparar(tx, ajena);
				const [orden, unidades] = await datos.crear();
				return { ...datos, orden, unidad: unidades[0] };
			});
			const { crear, inicial } = await preparar(tx, empresa);
			await expect(crear({ linea_pedido_id: otra.linea.id })).rejects.toMatchObject({
				status: 404
			});
			await expect(crear({ origen: 'stock', producto_id: otra.producto.id })).rejects.toMatchObject(
				{ status: 404 }
			);
			await expect(crear({ asignado_a: ajena.empleado.id })).rejects.toMatchObject({
				status: 404
			});
			await expect(numerarUnidadesTx(tx, otra.orden.id, empresa.usuario.id)).rejects.toMatchObject({
				status: 409
			});
			await expect(
				reordenarOrdenesTx(tx, [{ id: otra.orden.id, prioridad: 1 }], empresa.usuario.id)
			).rejects.toMatchObject({ status: 404 });
			await expect(estadoAnteriorAPausa(otra.unidad.id, inicial, tx)).rejects.toMatchObject({
				status: 404
			});
			await expect(detalleOrden(otra.orden.id, true)).rejects.toMatchObject({ status: 404 });
			await expect(eliminarOrdenServicio(otra.orden.id)).rejects.toMatchObject({ status: 404 });
			const intacta = await comoEmpresa(tx, ajena, empresa, async () =>
				tx.select().from(ordenes_fabricacion).where(eq(ordenes_fabricacion.id, otra.orden.id))
			);
			expect(intacta).toHaveLength(1);
		}));

	it('reordena y elimina', () =>
		conDb(async ({ tx, empresa }) => {
			const { crear } = await preparar(tx, empresa);
			const [orden] = await crear();
			await reordenarOrdenesTx(tx, [{ id: orden.id, prioridad: 2 }], empresa.usuario.id);
			const [guardada] = await tx
				.select()
				.from(ordenes_fabricacion)
				.where(eq(ordenes_fabricacion.id, orden.id));
			expect(guardada).toMatchObject({ posicion: 1, prioridad: 2 });
			await eliminarOrdenServicio(orden.id);
			const quedan = await tx
				.select()
				.from(unidades_fabricacion)
				.where(eq(unidades_fabricacion.orden_fabricacion_id, orden.id));
			expect(quedan).toEqual([]);
		}));
});
