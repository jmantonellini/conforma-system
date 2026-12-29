import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, crearEstado, crearPedidoDePrueba } from '#lib/server/db/prueba-datos.ts';
import { envios, pedidos, transportistas } from '#lib/server/db/schema/index.ts';
import { despacharConTransportistaTx } from './despacho.server';
import { entregarEnvio, enviosDePedido, listarEnvios } from './envios.server';
import {
	activarOCrearTransportista,
	fijarActivoTransportista,
	nombresTransportistas,
	renombrarTransportistaTx,
	transportistasGestion
} from './transportistas.server';

describe('transportistas y envíos', () => {
	it('crea, reactiva sin duplicar y renombra arrastrando el pedido', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const estado = await crearEstado(tx, 'ingresado');
			const pedido = await crearPedidoDePrueba(tx, {
				contacto_id: empresa.cliente.id,
				estado_id: estado.id,
				entrega_transportista: 'flete sur'
			});
			const { id, creado } = await activarOCrearTransportista(tx, 'Flete Sur');
			expect(creado).toBe(true);
			await fijarActivoTransportista(tx, id, false);
			expect(await nombresTransportistas(tx)).toEqual([]);
			expect(await activarOCrearTransportista(tx, 'FLETE SUR')).toEqual({
				id,
				nombre: 'Flete Sur',
				creado: false
			});
			await activarOCrearTransportista(tx, 'Otro');
			await expect(renombrarTransportistaTx(tx, id, 'otro')).rejects.toMatchObject({ status: 409 });
			await renombrarTransportistaTx(tx, id, 'Flete Norte');
			expect(await nombresTransportistas(tx)).toEqual(['Flete Norte', 'Otro']);
			const [actual] = await tx.select().from(pedidos).where(eq(pedidos.id, pedido.id));
			expect(actual.entrega_transportista).toBe('Flete Norte');
		}));

	it('no crea ni reactiva el transportista si el despacho falla', () =>
		conBaseDePrueba(async ({ tx }) => {
			const { id } = await activarOCrearTransportista(tx, 'Dormido');
			await fijarActivoTransportista(tx, id, false);
			for (const transportista of ['Nuevo', 'Dormido']) {
				await expect(
					tx.transaction((sp) =>
						despacharConTransportistaTx(
							sp,
							{ pedido_id: 0, transportista, cantidad_bultos: 1, lineas: [] },
							0
						)
					)
				).rejects.toMatchObject({ status: 404 });
			}
			expect(await transportistasGestion(tx)).toMatchObject([{ id, activo: false }]);
		}));

	it('entrega una sola vez y da 404 si el envío no existe', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const estado = await crearEstado(tx, 'ingresado');
			const pedido = await crearPedidoDePrueba(tx, {
				contacto_id: empresa.cliente.id,
				estado_id: estado.id
			});
			const { id: transportista_id } = await activarOCrearTransportista(tx, 'Flete');
			const [envio] = await tx
				.insert(envios)
				.values({ pedido_id: pedido.id, transportista_id, estado: 'despachado' })
				.returning();
			const leer = async () =>
				(await tx.select().from(envios).where(eq(envios.id, envio.id)))[0].fecha_entrega;

			await expect(entregarEnvio(tx, 0)).rejects.toMatchObject({ status: 404 });
			expect(await entregarEnvio(tx, envio.id)).toEqual({ pedidoId: pedido.id, entregado: true });
			await tx.update(envios).set({ fecha_entrega: new Date('2026-01-01') });
			expect(await entregarEnvio(tx, envio.id)).toEqual({ pedidoId: pedido.id, entregado: false });
			expect(await leer()).toEqual(new Date('2026-01-01'));
		}));

	it('no ve ni modifica transportistas y envíos de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const estado = await crearEstado(tx, 'ingresado');
				const pedido = await crearPedidoDePrueba(tx, {
					contacto_id: ajena.cliente.id,
					estado_id: estado.id
				});
				const { id } = await activarOCrearTransportista(tx, 'Ajeno');
				const [envio] = await tx
					.insert(envios)
					.values({ pedido_id: pedido.id, transportista_id: id, estado: 'despachado' })
					.returning();
				return { transportista: id, pedido: pedido.id, envio: envio.id };
			});

			expect(await nombresTransportistas(tx)).toEqual([]);
			expect(await transportistasGestion(tx)).toEqual([]);
			expect((await listarEnvios(tx, { page: 1, limit: 50 })).total).toBe(0);
			expect(await enviosDePedido(tx, otro.pedido)).toEqual([]);
			await expect(entregarEnvio(tx, otro.envio)).rejects.toMatchObject({ status: 404 });
			await expect(fijarActivoTransportista(tx, otro.transportista, false)).rejects.toMatchObject({
				status: 404
			});
			await expect(renombrarTransportistaTx(tx, otro.transportista, 'Mío')).rejects.toMatchObject({
				status: 404
			});
			await comoEmpresa(tx, ajena, empresa, async () => {
				const [envio] = await tx.select().from(envios).where(eq(envios.id, otro.envio));
				expect(envio.estado).toBe('despachado');
				const [fila] = await tx
					.select()
					.from(transportistas)
					.where(eq(transportistas.id, otro.transportista));
				expect(fila).toMatchObject({ nombre: 'Ajeno', activo: true });
			});
		}));
});
