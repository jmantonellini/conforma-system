import { randomUUID } from 'node:crypto';
import { and, count, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import {
	conBaseDePrueba,
	crearInsumoDePrueba,
	type EmpresaDePrueba
} from '#lib/server/db/prueba.ts';
import {
	grupos_reposicion,
	insumo_presentaciones,
	insumos,
	lugares,
	lugar_responsables,
	movimientos_insumos,
	ordenes_entrega
} from '#lib/server/db/schema/index.ts';
import {
	obtenerSaldoInsumoTx,
	registrarMovimientoInsumoTx
} from '#lib/modulos/insumos/inventario.server.ts';
import {
	anularOrdenTx,
	cargarOrdenTx,
	entregarOrdenTx,
	prepararOrdenTx,
	reabrirOrdenTx
} from './circuito.server';
import { comprobantesEntrega } from './comprobantes.server';
import { obtenerOrdenEntrega } from './consultas.server';
import { guardarOrdenEntregaTx, lineasDeOrdenTx } from './ordenes.server';
import { ordenesEnReparto } from './reparto.server';

const crearLugar = async (tx: Tx, { cliente, deposito }: EmpresaDePrueba) =>
	(
		await tx
			.insert(lugares)
			.values({ nombre: 'Centro', contacto_id: cliente.id, deposito_id: deposito.id })
			.returning()
	)[0];

const ingresar = (tx: Tx, empresa: EmpresaDePrueba, insumo_id: number, cantidad: number) =>
	registrarMovimientoInsumoTx(tx, {
		insumo_id,
		tipo: 'ingreso',
		cantidad,
		empleado_id: empresa.empleado.id,
		usuario_id: empresa.usuario.id,
		motivo: 'Prueba'
	});

const actorDe = ({ usuario, empleado }: EmpresaDePrueba) => ({
	acceso: { usuarioId: usuario.id, todos: true },
	empleadoId: empleado.id
});

const cantidades = (lineas: { id: number }[], ...valores: number[]) =>
	lineas.map(({ id }, i) => ({ linea_id: id, cantidad: valores[i] }));

async function preparar(
	tx: Tx,
	empresa: EmpresaDePrueba,
	lineas: { insumo_id: number; presentacion_id?: number; cantidad: number }[]
) {
	const actor = actorDe(empresa);
	const lugar = await crearLugar(tx, empresa);
	const id = await guardarOrdenEntregaTx(
		tx,
		{ lugar_id: lugar.id, orden_compra_cliente: '', notas: '', lineas },
		actor.acceso
	);
	const guardadas = await lineasDeOrdenTx(tx, id);
	return { id, actor, lineas: guardadas };
}

const entrega = (id: number, lineas: { linea_id: number; cantidad: number }[]) => ({
	id,
	clave: randomUUID(),
	usuario_id: 1,
	entregada_at: new Date(),
	recibio: 'Eva',
	lineas
});

const estadoDe = async (tx: Tx, id: number) =>
	(await tx.select().from(ordenes_entrega).where(eq(ordenes_entrega.id, id)))[0].estado;

describe('circuito de una entrega', () => {
	it('descuenta al cargar y devuelve lo que no se entregó', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			await ingresar(tx, empresa, insumo.id, 10);
			const saldo = () => obtenerSaldoInsumoTx(tx, insumo.id, empresa.deposito.id);
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: insumo.id, cantidad: 8 }
			]);

			await prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 6) }, actor);
			expect(await saldo()).toBe(10);
			await cargarOrdenTx(tx, id, actor);
			expect(await saldo()).toBe(4);

			await expect(
				entregarOrdenTx(tx, entrega(id, cantidades(lineas, 7)), actor)
			).rejects.toMatchObject({ status: 400 });
			await entregarOrdenTx(tx, entrega(id, cantidades(lineas, 5)), actor);
			expect(await saldo()).toBe(5);
			expect(await obtenerOrdenEntrega(id, actor.acceso, tx)).toMatchObject({
				estado: 'entregada',
				recibio: 'Eva',
				lineas: [{ cantidad: 8, cantidad_preparada: 6, cantidad_entregada: 5 }]
			});
		}));

	it('entrega directo desde preparada y al anular devuelve todo, aunque el insumo esté inactivo', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			await ingresar(tx, empresa, insumo.id, 10);
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: insumo.id, cantidad: 4 }
			]);
			await prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 4) }, actor);
			await entregarOrdenTx(tx, entrega(id, cantidades(lineas, 3)), actor);
			expect(await obtenerSaldoInsumoTx(tx, insumo.id)).toBe(7);

			await tx.update(insumos).set({ activo: false }).where(eq(insumos.id, insumo.id));
			await expect(
				anularOrdenTx(tx, { id, motivo: '' }, { ...actor, puedeAnularEntregadas: false })
			).rejects.toMatchObject({ status: 403 });
			await anularOrdenTx(tx, { id, motivo: '' }, { ...actor, puedeAnularEntregadas: true });
			expect(await obtenerSaldoInsumoTx(tx, insumo.id)).toBe(10);
			expect(await estadoDe(tx, id)).toBe('anulada');
			await expect(
				anularOrdenTx(tx, { id, motivo: '' }, { ...actor, puedeAnularEntregadas: true })
			).rejects.toMatchObject({ status: 409 });
		}));

	it('lista todo lo que falta, sumando renglones del mismo insumo', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const uno = await crearInsumoDePrueba(tx, { nombre: 'Lavandina' });
			const otro = await crearInsumoDePrueba(tx, { nombre: 'Jabón' });
			await ingresar(tx, empresa, uno.id, 5);
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: uno.id, cantidad: 3 },
				{ insumo_id: uno.id, cantidad: 3 },
				{ insumo_id: otro.id, cantidad: 1 }
			]);
			await expect(
				prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 3, 3, 1) }, actor)
			).rejects.toMatchObject({
				status: 400,
				body: { message: expect.stringMatching(/Lavandina \(hay 5 de 6 .*Jabón \(hay 0 de 1/) }
			});
			await prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 3, 2, 0) }, actor);
			expect(await estadoDe(tx, id)).toBe('preparada');
		}));

	it('vuelve a controlar el stock al cargar', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			await ingresar(tx, empresa, insumo.id, 5);
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: insumo.id, cantidad: 5 }
			]);
			await prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 5) }, actor);
			await registrarMovimientoInsumoTx(tx, {
				insumo_id: insumo.id,
				tipo: 'consumo',
				cantidad: 1,
				empleado_id: empresa.empleado.id,
				usuario_id: empresa.usuario.id,
				motivo: 'Otro consumo'
			});
			await expect(cargarOrdenTx(tx, id, actor)).rejects.toMatchObject({ status: 400 });
			await reabrirOrdenTx(tx, id, actor);
			expect((await lineasDeOrdenTx(tx, id))[0].cantidad_preparada).toBeNull();
		}));

	it('un bidón diluido descuenta solo el concentrado', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const concentrado = await crearInsumoDePrueba(tx);
			await ingresar(tx, empresa, concentrado.id, 5);
			const [bidon] = await tx
				.insert(insumo_presentaciones)
				.values({ insumo_id: concentrado.id, nombre: 'Bidón 5 L al 10 %', factor: 0.5 })
				.returning();
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: concentrado.id, presentacion_id: bidon.id, cantidad: 3 }
			]);
			await prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 3) }, actor);
			await cargarOrdenTx(tx, id, actor);
			expect(await obtenerSaldoInsumoTx(tx, concentrado.id)).toBe(3.5);
		}));

	it('reemplaza por otro del mismo grupo y recuerda lo pedido', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const [grupo] = await tx.insert(grupos_reposicion).values({ nombre: 'Franelas' }).returning();
			const pedido = await crearInsumoDePrueba(tx, {
				nombre: 'Franela A',
				grupo_reposicion_id: grupo.id
			});
			const reemplazo = await crearInsumoDePrueba(tx, {
				nombre: 'Franela B',
				grupo_reposicion_id: grupo.id
			});
			const ajeno = await crearInsumoDePrueba(tx);
			await ingresar(tx, empresa, reemplazo.id, 5);
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: pedido.id, cantidad: 2 }
			]);
			const [abierta] = (await obtenerOrdenEntrega(id, actor.acceso, tx)).lineas;
			expect(abierta).toMatchObject({
				stock: 0,
				alternativas: [{ id: reemplazo.id, nombre: 'Franela B', stock: 5 }]
			});
			const con = (insumo_id: number) => ({
				id,
				lineas: [{ linea_id: lineas[0].id, insumo_id, cantidad: 2 }]
			});
			await expect(prepararOrdenTx(tx, con(ajeno.id), actor)).rejects.toMatchObject({
				status: 400
			});
			await prepararOrdenTx(tx, con(reemplazo.id), actor);
			await cargarOrdenTx(tx, id, actor);
			expect((await obtenerOrdenEntrega(id, actor.acceso, tx)).lineas[0]).toMatchObject({
				nombre: 'Franela B',
				pedido: 'Franela A'
			});
			const [{ total }] = await tx
				.select({ total: count() })
				.from(movimientos_insumos)
				.where(
					and(
						eq(movimientos_insumos.orden_entrega_id, id),
						eq(movimientos_insumos.insumo_id, reemplazo.id)
					)
				);
			expect(total).toBe(1);
		}));

	it('exige que el usuario tenga un empleado y que las líneas sean las de la orden', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			await ingresar(tx, empresa, insumo.id, 5);
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: insumo.id, cantidad: 1 }
			]);
			await expect(
				prepararOrdenTx(tx, { id, lineas: [{ linea_id: 2_000_000_000, cantidad: 1 }] }, actor)
			).rejects.toMatchObject({ status: 409 });
			await prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 1) }, actor);
			await expect(cargarOrdenTx(tx, id, { ...actor, empleadoId: null })).rejects.toMatchObject({
				status: 400
			});
		}));

	it('repetir el mismo envío no entrega dos veces y otro distinto se rechaza', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			await ingresar(tx, empresa, insumo.id, 10);
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: insumo.id, cantidad: 4 }
			]);
			await prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 4) }, actor);
			const datos = entrega(id, cantidades(lineas, 4));
			const firma = {
				categoria: 'firma_recibe' as const,
				nombre_original: 'firma.webp',
				archivo_key: 'e1/entrega/1-a.webp',
				tamano_bytes: 10,
				miniatura: false
			};
			expect(await entregarOrdenTx(tx, datos, actor, [firma])).toBe(true);
			expect(await entregarOrdenTx(tx, datos, actor, [firma])).toBe(false);
			expect(await obtenerSaldoInsumoTx(tx, insumo.id)).toBe(6);
			expect(await comprobantesEntrega(id, tx)).toMatchObject([
				{ categoria: 'firma_recibe', clave: firma.archivo_key }
			]);
			await expect(
				entregarOrdenTx(tx, entrega(id, cantidades(lineas, 4)), actor)
			).rejects.toMatchObject({ status: 409 });
			expect(await obtenerOrdenEntrega(id, actor.acceso, tx)).toMatchObject({
				entrego: 'Ana Paz'
			});
		}));

	it('en reparto quedan las preparadas y cargadas de los lugares propios', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx, { nombre: 'Papel' });
			await ingresar(tx, empresa, insumo.id, 10);
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: insumo.id, cantidad: 4 }
			]);
			expect(await ordenesEnReparto(actor.acceso, tx)).toEqual([]);
			await prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 3) }, actor);
			await cargarOrdenTx(tx, id, actor);
			expect(await ordenesEnReparto(actor.acceso, tx)).toMatchObject([
				{
					id,
					codigo: 'OE-00001',
					estado: 'en_vehiculo',
					lugar: 'Centro',
					lineas: [{ id: lineas[0].id, nombre: 'Papel', preparada: 3 }]
				}
			]);
			expect(await ordenesEnReparto({ ...actor.acceso, todos: false }, tx)).toEqual([]);
			await entregarOrdenTx(tx, entrega(id, cantidades(lineas, 3)), actor);
			expect(await ordenesEnReparto(actor.acceso, tx)).toEqual([]);
		}));

	it('un supervisor solo entrega en sus lugares', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const insumo = await crearInsumoDePrueba(tx);
			await ingresar(tx, empresa, insumo.id, 5);
			const { id, actor, lineas } = await preparar(tx, empresa, [
				{ insumo_id: insumo.id, cantidad: 1 }
			]);
			await prepararOrdenTx(tx, { id, lineas: cantidades(lineas, 1) }, actor);
			const supervisor = { ...actor, acceso: { ...actor.acceso, todos: false } };
			const datos = entrega(id, cantidades(lineas, 1));
			await expect(entregarOrdenTx(tx, datos, supervisor)).rejects.toMatchObject({ status: 404 });
			const [{ lugar_id }] = await tx.select().from(ordenes_entrega);
			await tx.insert(lugar_responsables).values({ lugar_id, usuario_id: empresa.usuario.id });
			await entregarOrdenTx(tx, datos, supervisor);
			expect(await estadoDe(tx, id)).toBe('entregada');
		}));
});
