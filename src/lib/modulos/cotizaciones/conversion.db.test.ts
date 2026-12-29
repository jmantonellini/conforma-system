import { eq } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import { crearInsumoDePrueba } from '#lib/server/db/prueba.ts';
import { conDb, crearEstado } from '#lib/server/db/prueba-datos.ts';
import { cotizaciones, lineas_cotizacion, pedido_insumos } from '#lib/server/db/schema/index.ts';
import { convertirEnPedido } from './conversion.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

it('al convertir, los insumos internos no quedan con precio para el cliente', () =>
	conDb(async ({ tx, empresa }) => {
		await crearEstado(tx, 'pendiente');
		const aprobada = await crearEstado(tx, 'aprobada', 'cotizacion');
		const interno = await crearInsumoDePrueba(tx);
		const visible = await crearInsumoDePrueba(tx);
		const [cotizacion] = await tx
			.insert(cotizaciones)
			.values({
				numero_cotizacion: 'C-1',
				contacto_id: empresa.cliente.id,
				descripcion: 'Escape',
				estado_id: aprobada.id,
				precio_total: 500
			})
			.returning();
		const deInsumo = (insumo_id: number, visible_cliente: boolean) => ({
			cotizacion_id: cotizacion.id,
			insumo_id,
			visible_cliente,
			descripcion: 'Insumo',
			precio_unitario: 40,
			precio_lista_unitario: 40,
			costo_materiales: 40
		});
		await tx.insert(lineas_cotizacion).values([
			{
				cotizacion_id: cotizacion.id,
				es_personalizado: true,
				descripcion: 'Escape',
				precio_unitario: 500
			},
			deInsumo(interno.id, false),
			deInsumo(visible.id, true)
		]);

		const pedidoId = await convertirEnPedido(tx, cotizacion.id, empresa.usuario.id);

		const filas = await tx
			.select()
			.from(pedido_insumos)
			.where(eq(pedido_insumos.pedido_id, pedidoId));
		const porInsumo = new Map(filas.map((fila) => [fila.insumo_id, fila]));
		expect(porInsumo.get(interno.id)).toMatchObject({
			precio_unitario: 0,
			precio_lista_unitario: 40,
			costo_unitario: 40
		});
		expect(porInsumo.get(visible.id)?.precio_unitario).toBe(40);
	}));
