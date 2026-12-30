import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { conBaseDePrueba, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import { contactos, depositos, lugares, usuarios } from '#lib/server/db/schema/index.ts';
import { verificarDepositoSinLugaresTx } from '#lib/modulos/insumos/depositos.server.ts';
import { LugarSchema } from './lugares.schema';
import { guardarLugarTx, listarLugares, listarSupervisores } from './lugares.server';

const TODOS = { usuarioId: 0, todos: true };

const datos = (
	{ cliente, deposito, usuario }: EmpresaDePrueba,
	cambios: Partial<v.InferInput<typeof LugarSchema>> = {}
) =>
	v.parse(LugarSchema, {
		nombre: 'Sucursal Centro',
		contacto_id: cliente.id,
		deposito_id: deposito.id,
		responsables: [usuario.id],
		...cambios
	});

describe('lugares', () => {
	it('crea, edita y reemplaza a los supervisores', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const id = await guardarLugarTx(tx, datos(empresa, { coordenadas: '-31.4, -64.1' }));
			const [creado] = (await listarLugares({}, TODOS, tx)).data;
			expect(creado).toMatchObject({
				id,
				cliente: 'Banco',
				deposito: 'Central',
				latitud: -31.4,
				responsables: [{ id: empresa.usuario.id, nombre: 'Ana Paz' }]
			});

			await guardarLugarTx(tx, datos(empresa, { id, nombre: 'Casa Matriz', responsables: [] }));
			const { data, total } = await listarLugares({}, TODOS, tx);
			expect(total).toBe(1);
			expect(data[0]).toMatchObject({ nombre: 'Casa Matriz', latitud: null, responsables: [] });
		}));

	it('el tope se guarda, se conserva si no viene y se puede quitar', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const id = await guardarLugarTx(tx, datos(empresa, { tope_mensual: 150 }));
			const tope = async () =>
				(await tx.select().from(lugares).where(eq(lugares.id, id)))[0].tope_mensual;
			await guardarLugarTx(tx, datos(empresa, { id }));
			expect(await tope()).toBe(150);
			await guardarLugarTx(tx, datos(empresa, { id, tope_mensual: null }));
			expect(await tope()).toBeNull();
			expect(() => datos(empresa, { tope_mensual: 0 })).toThrow();
		}));

	it('no repite el nombre para el mismo cliente, sin importar mayúsculas', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const id = await guardarLugarTx(tx, datos(empresa));
			await expect(
				guardarLugarTx(tx, datos(empresa, { nombre: 'SUCURSAL CENTRO' }))
			).rejects.toMatchObject({ status: 400 });
			await expect(guardarLugarTx(tx, datos(empresa, { id }))).resolves.toBe(id);

			const [otro] = await tx
				.insert(contactos)
				.values({ razon_social: 'Otro', es_cliente: true })
				.returning();
			await expect(
				guardarLugarTx(tx, datos(empresa, { contacto_id: otro.id }))
			).resolves.toBeGreaterThan(id);
		}));

	it('rechaza cliente, depósito y supervisores de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			for (const cambios of [
				{ contacto_id: ajena.cliente.id },
				{ deposito_id: ajena.deposito.id },
				{ responsables: [ajena.usuario.id] }
			]) {
				await expect(guardarLugarTx(tx, datos(empresa, cambios))).rejects.toMatchObject({
					status: 400
				});
			}
			await expect(guardarLugarTx(tx, datos(empresa, { id: 2_000_000_000 }))).rejects.toMatchObject(
				{ status: 404 }
			);
			expect((await listarSupervisores(tx)).map((s) => s.id)).toEqual([empresa.usuario.id]);
		}));

	it('se puede seguir editando si el cliente o el supervisor quedaron inactivos', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const id = await guardarLugarTx(tx, datos(empresa));
			await tx.update(contactos).set({ activo: false }).where(eq(contactos.id, empresa.cliente.id));
			await tx.update(usuarios).set({ activo: false }).where(eq(usuarios.id, empresa.usuario.id));

			await expect(
				guardarLugarTx(tx, datos(empresa, { id, direccion: 'Colón 100' }))
			).resolves.toBe(id);
			await expect(
				guardarLugarTx(tx, datos(empresa, { nombre: 'Nuevo', responsables: [] }))
			).rejects.toMatchObject({ status: 400 });
		}));

	it('filtra por texto, estado, depósito y supervisor', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const [norte] = await tx
				.insert(depositos)
				.values({ codigo: 'NOR', nombre: 'Norte' })
				.returning();
			await guardarLugarTx(tx, datos(empresa, { localidad: 'Córdoba' }));
			await guardarLugarTx(
				tx,
				datos(empresa, {
					nombre: 'Planta',
					deposito_id: norte.id,
					responsables: [],
					activo: false
				})
			);
			const nombres = async (filtros: Parameters<typeof listarLugares>[0]) =>
				(await listarLugares(filtros, TODOS, tx)).data.map((lugar) => lugar.nombre);

			expect(await nombres({})).toEqual(['Planta', 'Sucursal Centro']);
			expect(await nombres({ direction: 'desc' })).toEqual(['Sucursal Centro', 'Planta']);
			expect(await nombres({ search: 'banco córdoba' })).toEqual(['Sucursal Centro']);
			expect(await nombres({ estado: 'inactivos' })).toEqual(['Planta']);
			expect(await nombres({ depositos: [norte.id] })).toEqual(['Planta']);
			expect(await nombres({ responsables: [empresa.usuario.id] })).toEqual(['Sucursal Centro']);
			expect(await listarLugares({ limit: 1, page: 2 }, TODOS, tx)).toMatchObject({
				total: 2,
				totalPages: 2,
				data: [{ nombre: 'Sucursal Centro' }]
			});
		}));

	it('un depósito que abastece lugares no se desactiva ni se elimina', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { id: depositoId } = empresa.deposito;
			const id = await guardarLugarTx(tx, datos(empresa));
			await expect(
				verificarDepositoSinLugaresTx(tx, depositoId, { soloActivos: true })
			).rejects.toMatchObject({ status: 400 });

			await tx.update(lugares).set({ activo: false }).where(eq(lugares.id, id));
			await expect(
				verificarDepositoSinLugaresTx(tx, depositoId, { soloActivos: true })
			).resolves.toBeUndefined();
			await expect(
				verificarDepositoSinLugaresTx(tx, depositoId, { soloActivos: false })
			).rejects.toMatchObject({ status: 400 });
		}));
});
