import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { crearInsumoDePrueba, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	conDb,
	crearLineaDePrueba,
	crearPedidoDePrueba,
	crearEstado,
	crearProductoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import {
	depositos,
	ordenes_fabricacion,
	producto_componentes,
	producto_insumos,
	tipos_insumo,
	unidades_medida
} from '#lib/server/db/schema/index.ts';
import {
	consumidoPorInsumoOrdenTx,
	depositoActivoTx,
	obtenerInsumosRequeridosOrdenTx,
	obtenerSaldoInsumoTx,
	registrarMovimientoInsumoTx,
	transferirInsumoTx
} from './inventario.server';

const mover = (
	tx: Tx,
	empresa: EmpresaDePrueba,
	insumo_id: number,
	tipo: 'ingreso' | 'consumo',
	cantidad: number,
	extra: Partial<Parameters<typeof registrarMovimientoInsumoTx>[1]> = {}
) =>
	registrarMovimientoInsumoTx(tx, {
		insumo_id,
		tipo,
		cantidad,
		empleado_id: empresa.empleado.id,
		usuario_id: empresa.usuario.id,
		motivo: 'Prueba',
		...extra
	});

const norte = async (tx: Tx, valores: Partial<typeof depositos.$inferInsert> = {}) =>
	(
		await tx
			.insert(depositos)
			.values({ codigo: 'NOR', nombre: 'Norte', ...valores })
			.returning()
	)[0];

const orden = async (tx: Tx, valores: Partial<typeof ordenes_fabricacion.$inferInsert> = {}) =>
	(
		await tx
			.insert(ordenes_fabricacion)
			.values({ nombre_trabajo: 'Trabajo', cantidad_total: 2, ...valores })
			.returning()
	)[0];

describe('movimientos de insumos', () => {
	it('no consume más de lo que hay en ese depósito', () =>
		conDb(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const otro = await norte(tx);
			await mover(tx, empresa, insumo.id, 'ingreso', 5);
			await expect(
				mover(tx, empresa, insumo.id, 'consumo', 1, { deposito_id: otro.id })
			).rejects.toMatchObject({ status: 400 });
			await expect(mover(tx, empresa, insumo.id, 'consumo', 6)).rejects.toMatchObject({
				status: 400
			});
			await mover(tx, empresa, insumo.id, 'consumo', 5);
			expect(await obtenerSaldoInsumoTx(tx, insumo.id)).toBe(0);
		}));

	it('lo que no lleva stock solo admite consumos', () =>
		conDb(async ({ tx, empresa }) => {
			const [tipo] = await tx
				.insert(tipos_insumo)
				.values({ codigo: 'hora', nombre: 'Horas', controla_stock: false })
				.returning();
			const [unidad] = await tx
				.insert(unidades_medida)
				.values({ codigo: 'h', nombre: 'Hora', dimension: 'general' })
				.returning();
			const insumo = await crearInsumoDePrueba(tx, { tipo_id: tipo.id, unidad_id: unidad.id });
			await expect(mover(tx, empresa, insumo.id, 'ingreso', 1)).rejects.toMatchObject({
				status: 400
			});
			await mover(tx, empresa, insumo.id, 'consumo', 3);
			await expect(
				transferirInsumoTx(tx, {
					insumo_id: insumo.id,
					origen_id: empresa.deposito.id,
					destino_id: (await norte(tx)).id,
					cantidad: 1,
					empleado_id: empresa.empleado.id,
					usuario_id: empresa.usuario.id,
					motivo: 'Prueba'
				})
			).rejects.toMatchObject({ status: 400 });
		}));

	it('rechaza insumos inactivos o ajenos y depósitos inactivos o ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const inactivo = await crearInsumoDePrueba(tx, { activo: false });
			const cerrado = await norte(tx, { activo: false });
			const ajeno = await comoEmpresa(tx, ajena, empresa, () => crearInsumoDePrueba(tx));
			await expect(mover(tx, empresa, inactivo.id, 'ingreso', 1)).rejects.toMatchObject({
				status: 404
			});
			await expect(mover(tx, empresa, ajeno.id, 'ingreso', 1)).rejects.toMatchObject({
				status: 404
			});
			for (const deposito_id of [cerrado.id, ajena.deposito.id]) {
				await expect(
					mover(tx, empresa, insumo.id, 'ingreso', 1, { deposito_id })
				).rejects.toMatchObject({ status: 400 });
			}
			expect(await depositoActivoTx(tx, undefined)).toBe(empresa.deposito.id);
		}));

	it('transfiere entre depósitos sin cambiar el total', () =>
		conDb(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const destino = await norte(tx);
			await mover(tx, empresa, insumo.id, 'ingreso', 10);
			const transferir = (cantidad: number, destino_id = destino.id) =>
				transferirInsumoTx(tx, {
					insumo_id: insumo.id,
					origen_id: empresa.deposito.id,
					destino_id,
					cantidad,
					empleado_id: empresa.empleado.id,
					usuario_id: empresa.usuario.id,
					motivo: 'Prueba'
				});
			await expect(transferir(1, empresa.deposito.id)).rejects.toMatchObject({ status: 400 });
			await expect(transferir(11)).rejects.toMatchObject({ status: 400 });
			await transferir(4);
			expect(await obtenerSaldoInsumoTx(tx, insumo.id, empresa.deposito.id)).toBe(6);
			expect(await obtenerSaldoInsumoTx(tx, insumo.id, destino.id)).toBe(4);
			expect(await obtenerSaldoInsumoTx(tx, insumo.id)).toBe(10);
		}));

	it('la receta de una orden se consume una sola vez', () =>
		conDb(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			const { id } = await orden(tx);
			await mover(tx, empresa, insumo.id, 'ingreso', 10);
			const receta = () =>
				mover(tx, empresa, insumo.id, 'consumo', 2, {
					fuente: 'receta',
					orden_fabricacion_id: id
				});
			await receta();
			await expect(receta()).rejects.toMatchObject({ status: 400 });
			expect(await consumidoPorInsumoOrdenTx(tx, id)).toEqual(new Map([[insumo.id, 2]]));
			expect(await obtenerSaldoInsumoTx(tx, insumo.id)).toBe(8);
		}));
});

describe('insumos requeridos por una orden', () => {
	it('suma la receta con sus componentes por la cantidad', () =>
		conDb(async ({ tx }) => {
			const chapa = await crearInsumoDePrueba(tx);
			const tornillo = await crearInsumoDePrueba(tx);
			const conjunto = await crearProductoDePrueba(tx);
			const parte = await crearProductoDePrueba(tx);
			await tx.insert(producto_insumos).values([
				{ producto_id: conjunto.id, insumo_id: chapa.id, cantidad: 3 },
				{ producto_id: conjunto.id, insumo_id: tornillo.id, cantidad: 1 },
				{ producto_id: parte.id, insumo_id: tornillo.id, cantidad: 4 }
			]);
			await tx
				.insert(producto_componentes)
				.values({ producto_id: conjunto.id, componente_id: parte.id, cantidad: 2 });
			const { id } = await orden(tx, { producto_id: conjunto.id });
			expect(await obtenerInsumosRequeridosOrdenTx(tx, id)).toEqual([
				{ insumo_id: chapa.id, cantidad: 6 },
				{ insumo_id: tornillo.id, cantidad: 18 }
			]);
		}));

	it('usa la composición guardada en la línea del pedido', () =>
		conDb(async ({ tx, empresa }) => {
			const chapa = await crearInsumoDePrueba(tx);
			const estado = await crearEstado(tx, 'ingresado');
			const pedido = await crearPedidoDePrueba(tx, {
				contacto_id: empresa.cliente.id,
				estado_id: estado.id
			});
			const linea = await crearLineaDePrueba(tx, pedido.id, {
				insumos_snapshot: [{ insumo_id: chapa.id, cantidad: 1.5 }]
			});
			const { id } = await orden(tx, { linea_pedido_id: linea.id });
			expect(await obtenerInsumosRequeridosOrdenTx(tx, id)).toEqual([
				{ insumo_id: chapa.id, cantidad: 3 }
			]);
		}));

	it('falla con ciclos, sin receta y con órdenes ajenas', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const uno = await crearProductoDePrueba(tx);
			const dos = await crearProductoDePrueba(tx);
			await tx.insert(producto_componentes).values([
				{ producto_id: uno.id, componente_id: dos.id },
				{ producto_id: dos.id, componente_id: uno.id }
			]);
			const conCiclo = await orden(tx, { producto_id: uno.id });
			const vacia = await orden(tx);
			const otra = await comoEmpresa(tx, ajena, empresa, () => orden(tx));
			await expect(obtenerInsumosRequeridosOrdenTx(tx, conCiclo.id)).rejects.toMatchObject({
				status: 400
			});
			await expect(obtenerInsumosRequeridosOrdenTx(tx, vacia.id)).rejects.toMatchObject({
				status: 400
			});
			await expect(obtenerInsumosRequeridosOrdenTx(tx, otra.id)).rejects.toMatchObject({
				status: 404
			});
		}));
});
