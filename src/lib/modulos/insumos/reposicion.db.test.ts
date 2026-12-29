import { count, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import {
	conBaseDePrueba,
	crearInsumoDePrueba,
	crearProveedorDePrueba,
	type EmpresaDePrueba
} from '#lib/server/db/prueba.ts';
import {
	depositos,
	grupos_reposicion,
	insumo_presentaciones,
	insumo_proveedores,
	notificaciones,
	orden_compra_lineas,
	ordenes_compra,
	reglas_reposicion
} from '#lib/server/db/schema/index.ts';
import { crearOrdenesReposicionTx } from '#lib/modulos/compras/reposicion.server.ts';
import { registrarMovimientoInsumoTx, transferirInsumoTx } from './inventario.server';
import { situacionReposicion } from './reposicion.server';

const mover = (
	tx: Tx,
	empresa: EmpresaDePrueba,
	insumo_id: number,
	tipo: 'ingreso' | 'consumo',
	cantidad: number
) =>
	registrarMovimientoInsumoTx(tx, {
		insumo_id,
		tipo,
		cantidad,
		empleado_id: empresa.empleado.id,
		usuario_id: empresa.usuario.id,
		motivo: 'Prueba'
	});

const avisos = async (tx: Tx) =>
	(
		await tx
			.select({ total: count() })
			.from(notificaciones)
			.where(eq(notificaciones.modulo, 'insumo'))
	)[0].total;

describe('avisos de reposición', () => {
	it('avisa una vez por caída y vuelve a avisar después de recuperarse', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			await mover(tx, empresa, insumo.id, 'ingreso', 20);
			await tx.insert(reglas_reposicion).values({
				deposito_id: empresa.deposito.id,
				insumo_id: insumo.id,
				minimo: 10,
				maximo: 30
			});

			await mover(tx, empresa, insumo.id, 'consumo', 10);
			expect(await avisos(tx)).toBe(0);
			await mover(tx, empresa, insumo.id, 'consumo', 1);
			await mover(tx, empresa, insumo.id, 'consumo', 1);
			expect(await avisos(tx)).toBe(1);

			await mover(tx, empresa, insumo.id, 'ingreso', 5);
			await mover(tx, empresa, insumo.id, 'consumo', 5);
			expect(await avisos(tx)).toBe(2);
		}));

	it('una transferencia avisa por el depósito de origen', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const [norte] = await tx
				.insert(depositos)
				.values({ codigo: 'NOR', nombre: 'Norte' })
				.returning();
			await mover(tx, empresa, insumo.id, 'ingreso', 20);
			await tx.insert(reglas_reposicion).values({
				deposito_id: empresa.deposito.id,
				insumo_id: insumo.id,
				minimo: 10,
				maximo: 30
			});
			await transferirInsumoTx(tx, {
				insumo_id: insumo.id,
				origen_id: empresa.deposito.id,
				destino_id: norte.id,
				cantidad: 15,
				empleado_id: empresa.empleado.id,
				usuario_id: empresa.usuario.id,
				motivo: 'Prueba'
			});
			expect(await avisos(tx)).toBe(1);
		}));
});

describe('órdenes de compra desde reposición', () => {
	it('suma el grupo, compra bultos enteros y no vuelve a pedir lo que está en camino', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const primero = await crearInsumoDePrueba(tx);
			const [grupo] = await tx
				.insert(grupos_reposicion)
				.values({ nombre: 'Franelas', unidad_id: primero.unidad_id })
				.returning();
			const segundo = await crearInsumoDePrueba(tx, {
				unidad_id: primero.unidad_id,
				grupo_reposicion_id: grupo.id
			});
			const tercero = await crearInsumoDePrueba(tx, {
				unidad_id: primero.unidad_id,
				grupo_reposicion_id: grupo.id
			});
			const proveedor = await crearProveedorDePrueba(tx);
			const [caja] = await tx
				.insert(insumo_presentaciones)
				.values({ insumo_id: segundo.id, nombre: 'Caja x 20', factor: 20 })
				.returning();
			await tx.insert(insumo_proveedores).values({
				insumo_id: segundo.id,
				proveedor_id: proveedor.id,
				presentacion_id: caja.id,
				ultimo_precio: 1.505,
				moneda: 'ARS',
				preferido: true
			});
			await mover(tx, empresa, segundo.id, 'ingreso', 4);
			await mover(tx, empresa, tercero.id, 'ingreso', 5);
			const [regla] = await tx
				.insert(reglas_reposicion)
				.values({
					deposito_id: empresa.deposito.id,
					grupo_id: grupo.id,
					minimo: 10,
					maximo: 50
				})
				.returning();

			const [antes] = await situacionReposicion(tx);
			expect(antes).toMatchObject({ stock: 9, en_camino: 0, estado: 'reponer', sugerido: 41 });
			expect(antes.opciones[0].id).toBe(segundo.id);

			const creadas = await crearOrdenesReposicionTx(
				tx,
				[{ regla_id: regla.id, insumo_id: segundo.id, cantidad: antes.sugerido }],
				{
					usuario_id: empresa.usuario.id,
					empleado_id: empresa.empleado.id,
					tipoCambio: null
				}
			);
			expect(creadas).toHaveLength(1);
			const [orden] = await tx.select().from(ordenes_compra);
			const [linea] = await tx.select().from(orden_compra_lineas);
			expect(linea).toMatchObject({ cantidad: 3, factor: 20, precio_unitario: 30.1 });
			expect(orden).toMatchObject({
				estado: 'borrador',
				deposito_id: empresa.deposito.id,
				condiciones: '30 días',
				total: 90.3
			});

			expect((await situacionReposicion(tx))[0]).toMatchObject({
				en_camino: 60,
				estado: 'pedido',
				sugerido: 0
			});
			await tx.update(ordenes_compra).set({ estado: 'cancelada' });
			expect((await situacionReposicion(tx))[0].estado).toBe('reponer');
		}));

	it('no arma órdenes de insumos sin proveedor ni ajenos a la regla', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const otro = await crearInsumoDePrueba(tx);
			const [regla] = await tx
				.insert(reglas_reposicion)
				.values({
					deposito_id: empresa.deposito.id,
					insumo_id: insumo.id,
					minimo: 1,
					maximo: 2
				})
				.returning();
			for (const insumo_id of [insumo.id, otro.id]) {
				await expect(
					crearOrdenesReposicionTx(tx, [{ regla_id: regla.id, insumo_id, cantidad: 1 }], {
						usuario_id: empresa.usuario.id,
						empleado_id: null,
						tipoCambio: null
					})
				).rejects.toMatchObject({ status: 400 });
			}
		}));
});
