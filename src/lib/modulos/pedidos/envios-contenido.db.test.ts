import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import type { EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	conDb,
	crearClienteDePrueba,
	crearEstado,
	crearLineaDePrueba,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import {
	envio_lineas,
	envios,
	lineas_pedido,
	pedidos,
	transportistas,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { entregaDelPedido, fijarEntregaDelCliente } from './entrega.server';
import {
	contenidoDeEnvios,
	describirContenido,
	listoDeLinea,
	validarContenidoEnvio
} from './envios.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function preparar(tx: Tx, empresa: EmpresaDePrueba) {
	const estado = await crearEstado(tx, 'ingresado');
	const pedido = await crearPedidoDePrueba(tx, {
		contacto_id: empresa.cliente.id,
		estado_id: estado.id
	});
	const tanque = await crearLineaDePrueba(tx, pedido.id, {
		descripcion_personalizada: 'Tanque',
		cantidad: 3,
		orden_linea: 0
	});
	const tapa = await crearLineaDePrueba(tx, pedido.id, {
		descripcion_personalizada: 'Tapa',
		cantidad: 2,
		orden_linea: 1
	});
	return { pedido, tanque, tapa };
}

async function enviar(tx: Tx, pedido_id: number, linea_pedido_id: number, cantidad: number) {
	const [transportista] = await tx.insert(transportistas).values({ nombre: 'Flete' }).returning();
	const [envio] = await tx
		.insert(envios)
		.values({ pedido_id, transportista_id: transportista.id })
		.returning();
	await tx.insert(envio_lineas).values({ envio_id: envio.id, linea_pedido_id, cantidad });
	return envio;
}

describe('contenido de un envío', () => {
	it('agrupa lo pedido y avisa si el envío completa el pedido', () =>
		conDb(async ({ tx, empresa }) => {
			const { pedido, tanque, tapa } = await preparar(tx, empresa);
			const parcial = await validarContenidoEnvio(tx, pedido.id, [
				{ linea_pedido_id: tanque.id, cantidad: 1 },
				{ linea_pedido_id: tanque.id, cantidad: 1 },
				{ linea_pedido_id: tapa.id, cantidad: 0 }
			]);
			expect(parcial).toEqual({
				contenido: [{ linea_pedido_id: tanque.id, cantidad: 2, descripcion: 'Tanque' }],
				completo: false
			});
			expect(describirContenido(parcial.contenido)).toBe('2 × Tanque');

			await enviar(tx, pedido.id, tanque.id, 2);
			const resto = await validarContenidoEnvio(tx, pedido.id, [
				{ linea_pedido_id: tanque.id, cantidad: 1 },
				{ linea_pedido_id: tapa.id, cantidad: 2 }
			]);
			expect(resto.completo).toBe(true);
		}));

	it('no deja enviar de más, vacío ni líneas de otro pedido o de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { pedido, tanque } = await preparar(tx, empresa);
			const otra = await comoEmpresa(tx, ajena, empresa, () => preparar(tx, ajena));
			await enviar(tx, pedido.id, tanque.id, 2);
			const validar = (linea_pedido_id: number, cantidad: number, pedidoId = pedido.id) =>
				validarContenidoEnvio(tx, pedidoId, [{ linea_pedido_id, cantidad }]);
			await expect(validar(tanque.id, 2)).rejects.toMatchObject({ status: 400 });
			await expect(validar(tanque.id, 0)).rejects.toMatchObject({ status: 400 });
			await expect(validar(otra.tanque.id, 1)).rejects.toMatchObject({ status: 400 });
			await expect(validar(otra.tanque.id, 1, otra.pedido.id)).rejects.toMatchObject({
				status: 400
			});
		}));

	it('el flete de recepción no se envía', () =>
		conDb(async ({ tx, empresa }) => {
			const { pedido } = await preparar(tx, empresa);
			const flete = await crearLineaDePrueba(tx, pedido.id, { es_flete_recepcion: true });
			await expect(
				validarContenidoEnvio(tx, pedido.id, [{ linea_pedido_id: flete.id, cantidad: 1 }])
			).rejects.toMatchObject({ status: 400 });
		}));

	it('junta el contenido por envío sin mostrar lo ajeno', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { pedido, tanque } = await preparar(tx, empresa);
			const envio = await enviar(tx, pedido.id, tanque.id, 1);
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const datos = await preparar(tx, ajena);
				return enviar(tx, datos.pedido.id, datos.tanque.id, 1);
			});
			const contenido = await contenidoDeEnvios([envio.id, otro.id]);
			expect([...contenido]).toEqual([
				[envio.id, [{ linea_pedido_id: tanque.id, descripcion: 'Tanque', cantidad: 1 }]]
			]);
		}));

	it('lo listo para enviar sale de las unidades terminadas', () =>
		conDb(async ({ tx, empresa }) => {
			const { pedido, tanque, tapa } = await preparar(tx, empresa);
			const enCurso = await crearEstado(tx, 'en_produccion', 'fabricacion');
			const terminado = await crearEstado(tx, 'terminado', 'fabricacion', true);
			await tx.insert(unidades_fabricacion).values(
				[terminado.id, enCurso.id, enCurso.id].map((estado_id, indice) => ({
					numero_serie: `S-${indice}`,
					descripcion: 'Unidad',
					linea_pedido_id: tanque.id,
					estado_id
				}))
			);
			const listos = (completado: boolean) =>
				tx
					.select({ id: lineas_pedido.id, listo: listoDeLinea(sql`${completado}`) })
					.from(lineas_pedido)
					.where(eq(lineas_pedido.pedido_id, pedido.id))
					.orderBy(lineas_pedido.orden_linea);
			expect(await listos(false)).toEqual([
				{ id: tanque.id, listo: 1 },
				{ id: tapa.id, listo: 0 }
			]);
			expect((await listos(true)).map((linea) => linea.listo)).toEqual([1, 2]);
		}));
});

describe('entrega del pedido', () => {
	it('copia los datos del cliente solo si el pedido no tiene propios', () =>
		conDb(async ({ tx }) => {
			const cliente = await crearClienteDePrueba(tx, {
				entrega_transportista: 'Vía Cargo',
				entrega_direccion: 'Mitre 1'
			});
			const estado = await crearEstado(tx, 'ingresado');
			const base = { contacto_id: cliente.id, estado_id: estado.id };
			const heredado = await crearPedidoDePrueba(tx, base);
			const propio = await crearPedidoDePrueba(tx, { ...base, entrega_direccion: 'Belgrano 2' });
			await fijarEntregaDelCliente(tx, heredado.id);
			await fijarEntregaDelCliente(tx, propio.id);
			const direcciones = await tx
				.select({ direccion: pedidos.entrega_direccion })
				.from(pedidos)
				.orderBy(pedidos.id);
			expect(direcciones).toEqual([{ direccion: 'Mitre 1' }, { direccion: 'Belgrano 2' }]);
		}));

	it('hereda la dirección del cliente aunque no tenga transportista', () =>
		conDb(async ({ tx }) => {
			const cliente = await crearClienteDePrueba(tx, { entrega_direccion: 'Mitre 1' });
			const estado = await crearEstado(tx, 'ingresado');
			const pedido = await crearPedidoDePrueba(tx, {
				contacto_id: cliente.id,
				estado_id: estado.id
			});
			expect((await entregaDelPedido(tx, pedido.id)).datos.direccion).toBe('Mitre 1');
		}));

	it('un pedido ajeno no existe', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, () => preparar(tx, ajena));
			await expect(entregaDelPedido(tx, otro.pedido.id)).rejects.toMatchObject({ status: 404 });
		}));
});
