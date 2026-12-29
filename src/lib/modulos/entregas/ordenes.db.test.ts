import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import {
	conBaseDePrueba,
	crearInsumoDePrueba,
	type EmpresaDePrueba
} from '#lib/server/db/prueba.ts';
import {
	depositos,
	insumo_presentaciones,
	insumos,
	lugares,
	lugar_responsables,
	notificaciones,
	ordenes_entrega,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { verificarDepositoSinLugaresTx } from '#lib/modulos/insumos/depositos.server.ts';
import { eliminarPresentacionTx } from '#lib/modulos/insumos/presentaciones.server.ts';
import { insumosEntrega, listarOrdenesEntrega, obtenerOrdenEntrega } from './consultas.server';
import { eliminarLugarTx } from './lugares.server';
import type { DatosOrdenEntrega } from './ordenes.schema';
import { eliminarOrdenEntregaTx, guardarOrdenEntregaTx } from './ordenes.server';

async function escenario(tx: Tx, empresa: EmpresaDePrueba) {
	const insumo = await crearInsumoDePrueba(tx, { nombre: 'Papel' });
	const [centro, sur] = await tx
		.insert(lugares)
		.values(
			['Centro', 'Sur'].map((nombre) => ({
				nombre,
				contacto_id: empresa.cliente.id,
				deposito_id: empresa.deposito.id
			}))
		)
		.returning();
	await tx
		.insert(lugar_responsables)
		.values({ lugar_id: centro.id, usuario_id: empresa.usuario.id });
	const datos = (cambios: Partial<DatosOrdenEntrega> = {}): DatosOrdenEntrega => ({
		lugar_id: centro.id,
		orden_compra_cliente: '',
		notas: '',
		lineas: [{ insumo_id: insumo.id, cantidad: 2 }],
		...cambios
	});
	const usuarioId = empresa.usuario.id;
	return {
		insumo,
		centro,
		sur,
		datos,
		oficina: { usuarioId, todos: true },
		supervisor: { usuarioId, todos: false }
	};
}

describe('órdenes de entrega', () => {
	it('numera, toma el depósito del lugar y avisa a quien prepara, salvo que la haya cargado', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { datos, supervisor, oficina } = await escenario(tx, empresa);
			const id = await guardarOrdenEntregaTx(tx, datos(), supervisor);
			const [deposito] = await tx
				.insert(usuarios)
				.values({
					username: `deposito-${empresa.id}`,
					password_hash: '-',
					rol_id: empresa.usuario.rol_id
				})
				.returning();
			await guardarOrdenEntregaTx(tx, datos({ notas: 'Portería' }), oficina);
			expect(await obtenerOrdenEntrega(id, supervisor, tx)).toMatchObject({
				codigo: 'OE-00001',
				deposito_id: empresa.deposito.id,
				supervisor_id: empresa.usuario.id,
				estado: 'por_preparar',
				lineas: [{ nombre: 'Papel', cantidad: 2, factor: 1 }]
			});
			expect(await tx.select().from(notificaciones)).toMatchObject([
				{
					usuario_id: deposito.id,
					titulo: 'OE-00002 para preparar',
					mensaje: 'Centro · Banco. Tiene notas'
				}
			]);
		}));

	it('el supervisor ve y carga solo lo de sus lugares, y no elige depósito', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { datos, sur, supervisor, oficina } = await escenario(tx, empresa);
			const [norte] = await tx
				.insert(depositos)
				.values({ codigo: 'NOR', nombre: 'Norte' })
				.returning();
			await expect(
				guardarOrdenEntregaTx(tx, datos({ lugar_id: sur.id }), supervisor)
			).rejects.toMatchObject({ status: 400 });
			const ajena = await guardarOrdenEntregaTx(tx, datos({ lugar_id: sur.id }), oficina);
			const propia = await guardarOrdenEntregaTx(
				tx,
				datos({ deposito_id: norte.id, supervisor_id: null }),
				supervisor
			);
			expect((await listarOrdenesEntrega({}, supervisor, tx)).data.map((o) => o.id)).toEqual([
				propia
			]);
			expect((await listarOrdenesEntrega({}, oficina, tx)).total).toBe(2);
			expect(await obtenerOrdenEntrega(propia, supervisor, tx)).toMatchObject({
				deposito_id: empresa.deposito.id,
				supervisor_id: empresa.usuario.id
			});
			await expect(obtenerOrdenEntrega(ajena, supervisor, tx)).rejects.toMatchObject({
				status: 404
			});
			await expect(
				guardarOrdenEntregaTx(tx, datos({ id: ajena }), supervisor)
			).rejects.toMatchObject({ status: 404 });
			await expect(eliminarOrdenEntregaTx(tx, ajena, supervisor)).rejects.toMatchObject({
				status: 404
			});
		}));

	it('rechaza datos de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const { datos, oficina, insumo } = await escenario(tx, empresa);
			const otro = await crearInsumoDePrueba(tx);
			const [caja] = await tx
				.insert(insumo_presentaciones)
				.values({ insumo_id: otro.id, nombre: 'Caja', factor: 10 })
				.returning();
			for (const cambios of [
				{ deposito_id: ajena.deposito.id },
				{ supervisor_id: ajena.usuario.id },
				{ lugar_id: 2_000_000_000 },
				{ lineas: [{ insumo_id: 2_000_000_000, cantidad: 1 }] },
				{ lineas: [{ insumo_id: insumo.id, presentacion_id: caja.id, cantidad: 1 }] }
			]) {
				await expect(guardarOrdenEntregaTx(tx, datos(cambios), oficina)).rejects.toHaveProperty(
					'status'
				);
			}
			expect((await listarOrdenesEntrega({}, oficina, tx)).total).toBe(0);
		}));

	it('se edita mientras está por preparar, aunque un insumo se haya desactivado', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { datos, oficina, insumo } = await escenario(tx, empresa);
			const id = await guardarOrdenEntregaTx(tx, datos(), oficina);
			await tx.update(insumos).set({ activo: false }).where(eq(insumos.id, insumo.id));
			await guardarOrdenEntregaTx(tx, datos({ id, notas: 'Portería' }), oficina);
			await expect(guardarOrdenEntregaTx(tx, datos(), oficina)).rejects.toMatchObject({
				status: 400
			});
			await tx.update(ordenes_entrega).set({ estado: 'preparada' });
			await expect(guardarOrdenEntregaTx(tx, datos({ id }), oficina)).rejects.toMatchObject({
				status: 409
			});
			await expect(eliminarOrdenEntregaTx(tx, id, oficina)).rejects.toMatchObject({ status: 409 });
		}));

	it('filtra por notas, estado y texto', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { datos, oficina, sur } = await escenario(tx, empresa);
			const conNotas = await guardarOrdenEntregaTx(tx, datos({ notas: 'Urgente' }), oficina);
			const enSur = await guardarOrdenEntregaTx(
				tx,
				datos({ lugar_id: sur.id, orden_compra_cliente: 'OC 4500' }),
				oficina
			);
			const ids = async (filtros: Parameters<typeof listarOrdenesEntrega>[0]) =>
				(await listarOrdenesEntrega(filtros, oficina, tx)).data.map((orden) => orden.id);
			expect(await ids({})).toEqual([enSur, conNotas]);
			expect(await ids({ notas: 'con' })).toEqual([conNotas]);
			expect(await ids({ search: '4500' })).toEqual([enSur]);
			expect(await ids({ search: 'OE-00001' })).toEqual([conNotas]);
			expect(await ids({ estados: ['entregada'] })).toEqual([]);
			expect(await ids({ sort: 'lugar', direction: 'asc' })).toEqual([conNotas, enSur]);
		}));

	it('protege lo que una orden está usando', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { datos, oficina, insumo, centro } = await escenario(tx, empresa);
			const [caja] = await tx
				.insert(insumo_presentaciones)
				.values({ insumo_id: insumo.id, nombre: 'Caja x 6', factor: 6 })
				.returning();
			expect((await insumosEntrega('papel', tx))[0].presentaciones).toHaveLength(1);
			await guardarOrdenEntregaTx(
				tx,
				datos({ lineas: [{ insumo_id: insumo.id, presentacion_id: caja.id, cantidad: 1 }] }),
				oficina
			);
			await tx.update(lugares).set({ activo: false });
			for (const intento of [
				() => eliminarPresentacionTx(tx, caja.id),
				() => eliminarLugarTx(tx, centro.id),
				() => verificarDepositoSinLugaresTx(tx, empresa.deposito.id, { soloActivos: true })
			]) {
				await expect(intento()).rejects.toMatchObject({ status: 400 });
			}
		}));
});
