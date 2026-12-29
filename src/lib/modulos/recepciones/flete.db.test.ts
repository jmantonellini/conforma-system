import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import type { EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	conDb,
	crearEstado,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import { lineas_pedido, pedidos } from '#lib/server/db/schema/index.ts';
import { aplicarFleteRecepcion } from './flete.server';

async function preparar(tx: Tx, empresa: EmpresaDePrueba, es_final = false) {
	const estado = await crearEstado(tx, es_final ? 'entregado' : 'ingresado', 'pedido', es_final);
	const pedido = await crearPedidoDePrueba(tx, {
		contacto_id: empresa.cliente.id,
		estado_id: estado.id,
		tipo_cambio: 1000
	});
	const aplicar = (pesos: number | null) =>
		aplicarFleteRecepcion(tx, { tipo: 'pedido', id: pedido.id }, pesos);
	const situacion = async () => {
		const [{ total }] = await tx
			.select({ total: pedidos.precio_total })
			.from(pedidos)
			.where(eq(pedidos.id, pedido.id));
		const lineas = await tx
			.select({ precio: lineas_pedido.precio_unitario })
			.from(lineas_pedido)
			.where(eq(lineas_pedido.pedido_id, pedido.id));
		return { total, fletes: lineas.map((linea) => linea.precio) };
	};
	return { aplicar, situacion };
}

describe('flete pagado al recibir', () => {
	it('se suma en dólares, se corrige sin duplicar y se puede quitar', () =>
		conDb(async ({ tx, empresa }) => {
			const { aplicar, situacion } = await preparar(tx, empresa);
			await aplicar(25000);
			expect(await situacion()).toEqual({ total: 1025, fletes: [25] });
			await aplicar(40000);
			expect(await situacion()).toEqual({ total: 1040, fletes: [40] });
			expect(await aplicar(40000)).toBeNull();
			await aplicar(null);
			expect(await situacion()).toEqual({ total: 1000, fletes: [] });
		}));

	it('no toca pedidos cerrados ni ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const cerrado = await preparar(tx, empresa, true);
			const otro = await comoEmpresa(tx, ajena, empresa, () => preparar(tx, ajena));
			await expect(cerrado.aplicar(1000)).rejects.toMatchObject({ status: 409 });
			await expect(otro.aplicar(1000)).rejects.toMatchObject({ status: 404 });
		}));
});
