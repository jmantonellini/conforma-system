import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { expect, it, vi } from 'vitest';
import { conDb, crearEstado } from '#lib/server/db/prueba-datos.ts';
import { lineas_pedido, pedidos } from '#lib/server/db/schema/index.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import { editarPedidoServicio, EdicionPedidoSchema } from './edicion.server';
import { crearPedidoServicio, PedidoSchema } from './pedidos.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

it('la fecha de entrega prometida es la elegida al crear y no se corre al editar', () =>
	conDb(async ({ tx, empresa }) => {
		await crearEstado(tx, 'pendiente');
		const linea = { tipo: 'concepto', descripcion: 'Trabajo', cantidad: 1, precio: 100 };
		await crearPedidoServicio(
			v.parse(PedidoSchema, {
				contacto_id: String(empresa.cliente.id),
				lineas: JSON.stringify([linea]),
				fecha_entrega_prometida: '2026-01-10',
				moneda: 'ARS',
				tipo_cambio: 1000
			}),
			empresa.usuario.id
		);
		const leer = async () => (await tx.select().from(pedidos))[0];
		const pedido = await leer();
		expect(fechaInput(pedido.fecha_entrega_prometida!)).toBe('2026-01-10');

		const [guardada] = await tx
			.select()
			.from(lineas_pedido)
			.where(eq(lineas_pedido.pedido_id, pedido.id));
		await editarPedidoServicio(
			v.parse(EdicionPedidoSchema, {
				pedido_id: pedido.id,
				precio_total: 100,
				fecha_entrega_prometida: fechaInput(pedido.fecha_entrega_prometida!),
				lineas: [{ ...linea, ref: `linea:${guardada.id}` }]
			}),
			empresa.usuario.id
		);
		expect(fechaInput((await leer()).fecha_entrega_prometida!)).toBe('2026-01-10');
	}));
