import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import type { EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	conDb,
	crearClienteDePrueba,
	crearEstado,
	crearFacturaDePrueba,
	crearLineaDePrueba,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import {
	cotizaciones,
	logs_sistema,
	ordenes_fabricacion,
	pagos,
	pedidos,
	recibos,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { cambiarClientePedido } from './cliente.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function preparar(tx: Tx, empresa: EmpresaDePrueba) {
	const estado = await crearEstado(tx, 'ingresado');
	const pedido = await crearPedidoDePrueba(tx, {
		contacto_id: empresa.cliente.id,
		estado_id: estado.id
	});
	const nuevo = await crearClienteDePrueba(tx, { razon_social: 'Cooperativa' });
	const cambiar = (contactoId = nuevo.id, pedidoId = pedido.id) =>
		cambiarClientePedido(pedidoId, contactoId, empresa.usuario.id);
	return { estado, pedido, nuevo, cambiar };
}

const clienteDe = async (tx: Tx, pedidoId: number) =>
	(await tx.select({ id: pedidos.contacto_id }).from(pedidos).where(eq(pedidos.id, pedidoId)))[0]
		.id;

describe('cambiar el cliente de un pedido', () => {
	it('arrastra cotización y unidades del cliente anterior y lo audita', () =>
		conDb(async ({ tx, empresa }) => {
			const { pedido, nuevo, cambiar } = await preparar(tx, empresa);
			const tercero = await crearClienteDePrueba(tx);
			const cotizada = await crearEstado(tx, 'aprobada', 'cotizacion');
			const fabricando = await crearEstado(tx, 'en_produccion', 'fabricacion');
			await tx.insert(cotizaciones).values({
				numero_cotizacion: 'COT-1',
				contacto_id: empresa.cliente.id,
				descripcion: 'Tanque',
				estado_id: cotizada.id,
				pedido_id: pedido.id
			});
			const linea = await crearLineaDePrueba(tx, pedido.id);
			const [orden] = await tx
				.insert(ordenes_fabricacion)
				.values({ nombre_trabajo: 'Tanque', linea_pedido_id: linea.id })
				.returning();
			const unidad = {
				descripcion: 'Unidad',
				estado_id: fabricando.id,
				contacto_id: empresa.cliente.id
			};
			await tx.insert(unidades_fabricacion).values([
				{ ...unidad, numero_serie: 'por-linea', linea_pedido_id: linea.id },
				{ ...unidad, numero_serie: 'por-orden', orden_fabricacion_id: orden.id },
				{
					...unidad,
					numero_serie: 'de-tercero',
					linea_pedido_id: linea.id,
					contacto_id: tercero.id
				},
				{ ...unidad, numero_serie: 'suelta' }
			]);

			await cambiar();

			expect(await clienteDe(tx, pedido.id)).toBe(nuevo.id);
			expect((await tx.select().from(cotizaciones))[0].contacto_id).toBe(nuevo.id);
			const unidades = await tx.select().from(unidades_fabricacion);
			expect(Object.fromEntries(unidades.map((u) => [u.numero_serie, u.contacto_id]))).toEqual({
				'por-linea': nuevo.id,
				'por-orden': nuevo.id,
				'de-tercero': tercero.id,
				suelta: empresa.cliente.id
			});
			const [log] = await tx.select().from(logs_sistema);
			expect(log.detalles).toBe('Cliente: Banco → Cooperativa');
		}));

	it('el mismo cliente no hace nada', () =>
		conDb(async ({ tx, empresa }) => {
			const { cambiar } = await preparar(tx, empresa);
			await cambiar(empresa.cliente.id);
			expect(await tx.select().from(logs_sistema)).toEqual([]);
		}));

	it('rechaza pedidos históricos, con recibos o con facturas', () =>
		conDb(async ({ tx, empresa }) => {
			const { estado, pedido, cambiar } = await preparar(tx, empresa);
			const base = { contacto_id: empresa.cliente.id, estado_id: estado.id };
			const historico = await crearPedidoDePrueba(tx, { ...base, historico: true });
			const facturado = await crearPedidoDePrueba(tx, base);
			await crearFacturaDePrueba(tx, empresa.cliente.id, { pedido_id: facturado.id });
			const [recibo] = await tx
				.insert(recibos)
				.values({ numero: 1, contacto_id: empresa.cliente.id, fecha: new Date(), total: 10 })
				.returning();
			await tx
				.insert(pagos)
				.values({ pedido_id: pedido.id, monto: 10, monto_aplicado: 10, recibo_id: recibo.id });

			await expect(cambiar(undefined, historico.id)).rejects.toMatchObject({ status: 400 });
			await expect(cambiar(undefined, facturado.id)).rejects.toMatchObject({ status: 409 });
			await expect(cambiar()).rejects.toMatchObject({ status: 409 });
			expect(await clienteDe(tx, pedido.id)).toBe(empresa.cliente.id);
		}));

	it('no acepta clientes ni pedidos de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { pedido, cambiar } = await preparar(tx, empresa);
			const otra = await comoEmpresa(tx, ajena, empresa, () => preparar(tx, ajena));
			await expect(cambiar(ajena.cliente.id)).rejects.toMatchObject({ status: 404 });
			await expect(cambiar(undefined, otra.pedido.id)).rejects.toMatchObject({ status: 404 });
			expect(await clienteDe(tx, pedido.id)).toBe(empresa.cliente.id);
		}));
});
