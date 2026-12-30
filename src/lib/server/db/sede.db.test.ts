import { eq, inArray } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { comoSede, crearInsumoDePrueba, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import { conDb, crearFacturaDePrueba } from '#lib/server/db/prueba-datos.ts';
import {
	adjuntos,
	depositos,
	empleados,
	factura_lineas,
	facturas,
	lugar_responsables,
	lugares,
	movimientos_insumos,
	notificaciones,
	orden_compra_lineas,
	orden_entrega_lineas,
	ordenes_compra,
	ordenes_entrega,
	permisos,
	roles,
	roles_permisos,
	sedes,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { crearProveedorDePrueba } from '#lib/server/db/prueba.ts';
import { guardarOrdenCompraTx } from '#lib/modulos/compras/ordenes.server.ts';
import { guardarLugarTx, listarLugares } from '#lib/modulos/entregas/lugares.server.ts';
import { listarOrdenesEntrega } from '#lib/modulos/entregas/consultas.server.ts';
import { guardarOrdenEntregaTx } from '#lib/modulos/entregas/ordenes.server.ts';
import { listarFacturas } from '#lib/modulos/finanzas/facturas-listado.server.ts';
import { puntosDeVenta } from '#lib/modulos/finanzas/puntos-venta.server.ts';
import { depositosActivos, stockPorDeposito } from '#lib/modulos/insumos/depositos.server.ts';
import {
	depositoPredeterminadoTx,
	registrarMovimientoInsumoTx
} from '#lib/modulos/insumos/inventario.server.ts';
import { filasPersonal } from '#lib/modulos/personal/movimientos.server.ts';
import { listarEmpleados, obtenerEmpleado } from '#lib/modulos/personal/personal.server.ts';
import { limiteDelUsuario, SIN_SEDE_ASIGNADA } from './sede';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

const rechazo = (status: number, texto: RegExp) =>
	expect.objectContaining({
		status,
		body: expect.objectContaining({ message: expect.stringMatching(texto) })
	});

async function crearUsuario(tx: Tx, rol_id: number, sede_id: number | null, nombre: string) {
	const [empleado] = await tx
		.insert(empleados)
		.values({ nombre, apellido: 'Prueba', sede_id })
		.returning();
	const [usuario] = await tx
		.insert(usuarios)
		.values({
			username: `sede-${crypto.randomUUID()}`,
			password_hash: '-',
			rol_id,
			empleado_id: empleado.id
		})
		.returning();
	return { empleado, usuario };
}

async function escenario(tx: Tx, empresa: EmpresaDePrueba) {
	const insumo = await crearInsumoDePrueba(tx, { nombre: 'Papel' });
	const proveedor = await crearProveedorDePrueba(tx);
	const [rol] = await tx.insert(roles).values({ nombre: 'supervisor' }).returning();
	const concedidos = await tx
		.select({ id: permisos.id, accion: permisos.accion })
		.from(permisos)
		.where(eq(permisos.modulo, 'entregas'));
	await tx
		.insert(roles_permisos)
		.values(concedidos.map(({ id }) => ({ rol_id: rol.id, permiso_id: id })));

	const crear = async (nombre: string, punto_venta: number) => {
		const [sede] = await tx.insert(sedes).values({ nombre, punto_venta }).returning();
		const [deposito] = await tx
			.insert(depositos)
			.values({ codigo: nombre, nombre, sede_id: sede.id })
			.returning();
		const { empleado, usuario } = await crearUsuario(tx, rol.id, sede.id, nombre);
		const [lugar] = await tx
			.insert(lugares)
			.values({ nombre, contacto_id: empresa.cliente.id, deposito_id: deposito.id })
			.returning();
		await tx.insert(lugar_responsables).values({ lugar_id: lugar.id, usuario_id: usuario.id });
		await registrarMovimientoInsumoTx(tx, {
			insumo_id: insumo.id,
			tipo: 'ingreso',
			cantidad: punto_venta,
			deposito_id: deposito.id,
			empleado_id: empleado.id,
			usuario_id: usuario.id,
			motivo: 'Compra'
		});
		const pedir = () =>
			guardarOrdenEntregaTx(
				tx,
				{
					lugar_id: lugar.id,
					orden_compra_cliente: '',
					notas: '',
					lineas: [{ insumo_id: insumo.id, cantidad: 1 }]
				},
				{ usuarioId: usuario.id, todos: true }
			);
		const comprar = (deposito_id?: number) =>
			guardarOrdenCompraTx(
				tx,
				{
					proveedor_id: proveedor.id,
					fecha: '2026-10-01',
					moneda: 'ARS',
					deposito_id,
					lineas: [{ insumo_id: insumo.id, descripcion: 'Papel', cantidad: 1, precio_unitario: 10 }]
				} as Parameters<typeof guardarOrdenCompraTx>[1],
				{ usuarioId: usuario.id, veImportes: true }
			);
		const orden = await pedir();
		const compra = await comprar(deposito.id);
		const factura = await crearFacturaDePrueba(tx, empresa.cliente.id, { punto_venta });
		await tx.insert(factura_lineas).values({
			factura_id: factura.id,
			orden: 1,
			descripcion: nombre,
			cantidad: 1,
			precio_unitario: 1,
			importe: 1
		});
		const archivo = { nombre_original: nombre, archivo_key: `${nombre}.pdf` };
		await tx.insert(adjuntos).values([
			{ ...archivo, orden_entrega_id: orden },
			{ ...archivo, empleado_id: empleado.id }
		]);
		return { sede, deposito, empleado, usuario, lugar, orden, compra, factura, pedir, comprar };
	};
	return {
		insumo,
		rol,
		proveedor,
		venado: await crear('Venado', 5),
		cordoba: await crear('Córdoba', 6)
	};
}

const RESTRINGIDAS: PgTable[] = [
	sedes,
	depositos,
	lugares,
	lugar_responsables,
	ordenes_entrega,
	orden_entrega_lineas,
	movimientos_insumos,
	ordenes_compra,
	orden_compra_lineas,
	facturas,
	factura_lineas
];

describe('límite por sede', () => {
	it('cada tabla muestra solo lo de la sede, nada sin sede asignada y todo sin límite', () =>
		conDb(async ({ tx, empresa }) => {
			const { venado } = await escenario(tx, empresa);
			const contar = async () => {
				const cantidades: number[] = [];
				for (const tabla of RESTRINGIDAS) cantidades.push(await tx.$count(tabla));
				return cantidades;
			};
			const una = RESTRINGIDAS.map(() => 1);
			expect(await comoSede(tx, venado.sede.id, contar)).toEqual(una);
			expect(await comoSede(tx, SIN_SEDE_ASIGNADA, contar)).toEqual(una.map(() => 0));
			const todas = await contar();
			expect(todas).toEqual(RESTRINGIDAS.map((tabla) => (tabla === depositos ? 3 : 2)));

			const archivos = () => tx.$count(adjuntos);
			expect(await comoSede(tx, venado.sede.id, archivos)).toBe(2);
			expect(await comoSede(tx, SIN_SEDE_ASIGNADA, archivos)).toBe(0);
			expect(await archivos()).toBe(4);
		}));

	it('los listados de cada módulo salen filtrados', () =>
		conDb(async ({ tx, empresa }) => {
			const { cordoba, venado, insumo } = await escenario(tx, empresa);
			const acceso = { usuarioId: cordoba.usuario.id, todos: true };
			await comoSede(tx, cordoba.sede.id, async () => {
				const entregas = await listarOrdenesEntrega({}, acceso);
				expect(entregas.data.map(({ id }) => id)).toEqual([cordoba.orden]);
				const destinos = await listarLugares({}, acceso);
				expect([destinos.total, destinos.data[0].nombre]).toEqual([1, 'Córdoba']);
				expect(
					(await listarFacturas({ busqueda: '', clase: 'todas', pagina: 1 })).data
				).toHaveLength(1);
				expect(await stockPorDeposito(tx, insumo.id)).toMatchObject([
					{ nombre: 'Córdoba', stock: 6 }
				]);
				expect(await listarEmpleados({})).toMatchObject({ total: 1, data: [{ sede: 'Córdoba' }] });
				expect((await filasPersonal()).map(({ id }) => id)).toEqual([cordoba.empleado.id]);
				await expect(obtenerEmpleado(venado.empleado.id)).rejects.toEqual(
					rechazo(404, /Empleado no encontrado/)
				);
				expect((await puntosDeVenta(tx, 3)).map(({ numero }) => numero)).toEqual([6]);
			});
			expect(await comoSede(tx, SIN_SEDE_ASIGNADA, () => puntosDeVenta(tx, 3))).toEqual([]);
		}));

	it('no deja cargar ni modificar nada de otra sede', () =>
		conDb(async ({ tx, empresa }) => {
			const { cordoba, venado, insumo } = await escenario(tx, empresa);
			await comoSede(tx, cordoba.sede.id, async () => {
				await expect(venado.pedir()).rejects.toEqual(rechazo(400, /Elegí un lugar activo/));
				await expect(venado.comprar(venado.deposito.id)).rejects.toEqual(
					rechazo(400, /Elegí otro depósito/)
				);
				await expect(
					registrarMovimientoInsumoTx(tx, {
						insumo_id: insumo.id,
						tipo: 'consumo',
						cantidad: 1,
						deposito_id: venado.deposito.id,
						empleado_id: cordoba.empleado.id,
						usuario_id: cordoba.usuario.id,
						motivo: 'Uso'
					})
				).rejects.toEqual(rechazo(400, /Elegí un depósito activo/));
				await expect(
					tx.transaction((anidada) =>
						crearFacturaDePrueba(anidada, empresa.cliente.id, { punto_venta: 5 })
					)
				).rejects.toMatchObject({ cause: { code: '42501' } });
				const tocadas = await tx
					.update(ordenes_entrega)
					.set({ notas: 'x' })
					.where(inArray(ordenes_entrega.id, [venado.orden, cordoba.orden]))
					.returning({ id: ordenes_entrega.id });
				expect(tocadas).toEqual([{ id: cordoba.orden }]);
			});
		}));

	it('sigue la numeración de la empresa y usa el depósito de la sede', () =>
		conDb(async ({ tx, empresa }) => {
			const { cordoba, venado } = await escenario(tx, empresa);
			await comoSede(tx, venado.sede.id, async () => {
				const orden = await venado.pedir();
				const compra = await venado.comprar();
				const [entrega] = await tx
					.select()
					.from(ordenes_entrega)
					.where(eq(ordenes_entrega.id, orden));
				expect(entrega.numero).toBe(3);
				const [comprada] = await tx
					.select()
					.from(ordenes_compra)
					.where(eq(ordenes_compra.id, compra));
				expect(comprada).toMatchObject({ numero: 3, deposito_id: venado.deposito.id });
				expect(await depositosActivos(tx)).toMatchObject([
					{ id: venado.deposito.id, predeterminado: true }
				]);
			});
			expect(await depositoPredeterminadoTx(tx)).toBe(empresa.deposito.id);
			await tx
				.update(depositos)
				.set({ activo: false })
				.where(eq(depositos.id, cordoba.deposito.id));
			await comoSede(tx, cordoba.sede.id, () =>
				expect(depositoPredeterminadoTx(tx)).rejects.toEqual(rechazo(400, /no tiene un depósito/))
			);
		}));

	it('no mezcla sedes en una entrega ni al cambiar el depósito de un lugar', () =>
		conDb(async ({ tx, empresa }) => {
			const { cordoba, venado, insumo } = await escenario(tx, empresa);
			await expect(
				guardarOrdenEntregaTx(
					tx,
					{
						lugar_id: venado.lugar.id,
						deposito_id: cordoba.deposito.id,
						orden_compra_cliente: '',
						notas: '',
						lineas: [{ insumo_id: insumo.id, cantidad: 1 }]
					},
					{ usuarioId: empresa.usuario.id, todos: true }
				)
			).rejects.toEqual(rechazo(400, /es de otra sede/));
			const mover = (deposito_id: number) =>
				guardarLugarTx(tx, {
					id: venado.lugar.id,
					nombre: 'Venado',
					contacto_id: empresa.cliente.id,
					deposito_id,
					responsables: [],
					activo: true
				} as unknown as Parameters<typeof guardarLugarTx>[1]);
			await expect(mover(cordoba.deposito.id)).rejects.toEqual(rechazo(400, /ya tiene entregas/));
			const [otro] = await tx
				.insert(depositos)
				.values({ codigo: 'V2', nombre: 'Venado 2', sede_id: venado.sede.id })
				.returning();
			expect(await mover(otro.id)).toBe(venado.lugar.id);
		}));

	it('avisa una entrega nueva solo a quienes ven esa sede', () =>
		conDb(async ({ tx, empresa }) => {
			const { cordoba, venado } = await escenario(tx, empresa);
			await tx.delete(notificaciones);
			const id = await comoSede(tx, cordoba.sede.id, cordoba.pedir);
			const avisados = await tx
				.select({ usuario: notificaciones.usuario_id })
				.from(notificaciones)
				.where(eq(notificaciones.link, `/entregas/${id}`));
			expect(avisados).toEqual([{ usuario: empresa.usuario.id }]);
			await tx.delete(notificaciones);
			await venado.pedir();
			expect(await tx.$count(notificaciones)).toBe(1);
		}));
});

describe('límite de cada usuario', () => {
	const limiteDe = async (tx: Tx, id: number) => {
		const [fila] = await tx
			.select({ limite: limiteDelUsuario })
			.from(usuarios)
			.leftJoin(empleados, eq(empleados.id, usuarios.empleado_id))
			.where(eq(usuarios.id, id));
		return fila.limite;
	};

	it('sin sedes activas nadie está limitado', () =>
		conDb(async ({ tx, empresa }) => {
			const [rol] = await tx.insert(roles).values({ nombre: 'supervisor' }).returning();
			const { usuario } = await crearUsuario(tx, rol.id, null, 'Luis');
			expect(await limiteDe(tx, usuario.id)).toBeNull();
			await tx.insert(sedes).values({ nombre: 'Cerrada', activo: false });
			expect(await limiteDe(tx, usuario.id)).toBeNull();
			await tx.insert(sedes).values({ nombre: 'Venado' });
			expect(await limiteDe(tx, usuario.id)).toBe(SIN_SEDE_ASIGNADA);
			expect(await limiteDe(tx, empresa.usuario.id)).toBeNull();
		}));

	it('toma la sede del empleado, salvo que el rol vea todas', () =>
		conDb(async ({ tx, empresa }) => {
			const { rol, venado } = await escenario(tx, empresa);
			expect(await limiteDe(tx, venado.usuario.id)).toBe(venado.sede.id);
			const [todas] = await tx.select().from(permisos).where(eq(permisos.modulo, 'sedes'));
			await tx.insert(roles_permisos).values({ rol_id: rol.id, permiso_id: todas.id });
			expect(await limiteDe(tx, venado.usuario.id)).toBeNull();
		}));
});
