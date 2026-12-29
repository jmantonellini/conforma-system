import { describe, expect, it } from 'vitest';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import { crearEstado, crearPedidoDePrueba } from '#lib/server/db/prueba-datos.ts';
import { recepciones_pieza } from '#lib/server/db/schema/index.ts';
import { recepcionDeEntidadTx } from './recepciones.server';

describe('recepcionDeEntidadTx', () => {
	it('solo devuelve la recepción de la entidad indicada', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const estado = await crearEstado(tx, 'pendiente');
			const base = { contacto_id: empresa.cliente.id, estado_id: estado.id };
			const pedido = await crearPedidoDePrueba(tx, base);
			const otro = await crearPedidoDePrueba(tx, base);
			const [recepcion] = await tx
				.insert(recepciones_pieza)
				.values({ pedido_id: pedido.id, fecha_recepcion: new Date(), estado_pieza: 'buena' })
				.returning();
			const buscar = (entidadId: number, columna = recepciones_pieza.pedido_id) =>
				recepcionDeEntidadTx(tx, recepcion.id, columna, entidadId);

			await expect(buscar(pedido.id)).resolves.toBeDefined();
			await expect(buscar(otro.id)).rejects.toMatchObject({ status: 404 });
			await expect(
				recepcionDeEntidadTx(tx, recepcion.id, recepciones_pieza.cotizacion_id, pedido.id)
			).rejects.toMatchObject({ status: 404 });
		}));
});
