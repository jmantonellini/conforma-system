import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { conBaseDePrueba, crearProveedorDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, crearClienteDePrueba } from '#lib/server/db/prueba-datos.ts';
import { contactos, proveedores } from '#lib/server/db/schema/index.ts';
import {
	ContactoRapidoSchema,
	ContactoSchema,
	ContactoUpdateSchema,
	ImportarContactosSchema
} from './contactos.schema';
import {
	actualizarContactoTx,
	contactoPorId,
	crearContactoRapidoTx,
	crearContactoTx,
	desactivarContacto,
	hayContactosConCuit,
	importarContactosTx,
	listarContactos,
	pedidosDeContacto,
	proveedoresConContacto
} from './contactos.server';

const alta = (extra: object) =>
	v.parse(ContactoSchema, { razon_social: 'Lonas SA', rol: 'ninguno', ...extra });
const cambio = (id: number, extra: object) =>
	v.parse(ContactoUpdateSchema, { id: String(id), razon_social: 'Lonas SA', ...extra });

describe('contactos', () => {
	it('da de alta según el rol y lista solo los propios', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const proveedor = await crearContactoTx(
				tx,
				alta({ rol: 'proveedor', codigo: 'P1', saldo_disponible: 50 })
			);
			const distribuidor = await crearContactoTx(
				tx,
				alta({ razon_social: 'Distri', es_distribuidor: 'on' })
			);
			expect(proveedor.es_cliente).toBe(false);
			expect(distribuidor).toMatchObject({ es_cliente: true, es_distribuidor: true });

			const { data, total } = await listarContactos(tx, { rol: 'proveedor' }, false);
			expect(total).toBe(1);
			expect(data).toMatchObject([
				{ id: proveedor.id, es_proveedor: true, saldo_disponible: null }
			]);
			const todos = await listarContactos(tx, {}, true);
			expect(todos.data.map((c) => c.id)).not.toContain(ajena.cliente.id);
			expect(todos.data.map((c) => c.id)).toContain(empresa.cliente.id);
			expect(await proveedoresConContacto(tx)).toMatchObject([
				{ codigo: 'P1', contacto_id: proveedor.id, empresa: 'Lonas SA' }
			]);
		}));

	it('el alta rápida reutiliza solo contactos propios', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const rapido = v.parse(ContactoRapidoSchema, { razon_social: 'Banco' });
			expect(await crearContactoRapidoTx(tx, rapido)).toMatchObject({
				id: empresa.cliente.id,
				reutilizado: true
			});
			await desactivarContacto(tx, empresa.cliente.id);
			expect(await crearContactoRapidoTx(tx, rapido)).toMatchObject({ reutilizado: false });
		}));

	it('actualiza, sin tocar el saldo sin permiso, y agrega o quita el proveedor', () =>
		conBaseDePrueba(async ({ tx }) => {
			const { id } = await crearContactoTx(tx, alta({ rol: 'cliente', saldo_disponible: 80 }));
			await actualizarContactoTx(
				tx,
				cambio(id, { rol: 'proveedor', condiciones_pago: '30 días', saldo_disponible: 1 }),
				false
			);
			expect(await contactoPorId(tx, id, true)).toMatchObject({
				es_cliente: false,
				saldo_disponible: 80,
				proveedor: { condiciones_pago: '30 días' }
			});
			await actualizarContactoTx(tx, cambio(id, { rol: 'cliente', saldo_disponible: 1 }), true);
			expect(await contactoPorId(tx, id, false)).toMatchObject({
				es_cliente: true,
				saldo_disponible: null,
				proveedor: null
			});
		}));

	it('no lee ni modifica contactos de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const id = ajena.cliente.id;
			await expect(
				actualizarContactoTx(tx, cambio(id, { rol: 'proveedor' }), true)
			).rejects.toMatchObject({ status: 404 });
			await expect(contactoPorId(tx, id, true)).rejects.toMatchObject({ status: 404 });
			await desactivarContacto(tx, id);
			expect(await pedidosDeContacto(tx, id, true)).toEqual([]);
			expect(await tx.select().from(proveedores)).toEqual([]);
			const [intacto] = await comoEmpresa(tx, ajena, empresa, async () =>
				tx.select().from(contactos).where(eq(contactos.id, id))
			);
			expect(intacto).toMatchObject({ razon_social: 'Banco', activo: true });
		}));

	it('importar actualiza por CUIT y no pisa los de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const cuit = '30541575231';
			await comoEmpresa(tx, ajena, empresa, () =>
				crearClienteDePrueba(tx, { cuit, razon_social: 'Ajena' })
			);
			expect(await hayContactosConCuit(tx, [cuit, undefined])).toBe(false);
			const filas = (razon_social: string) =>
				v.parse(ImportarContactosSchema, [
					{ razon_social, cuit, rol: 'proveedor', codigo_proveedor: razon_social }
				]);
			await importarContactosTx(tx, filas('Uno'));
			expect(await hayContactosConCuit(tx, [cuit])).toBe(true);
			await importarContactosTx(tx, filas('Dos'));
			expect(await proveedoresConContacto(tx)).toMatchObject([{ codigo: 'Dos', empresa: 'Dos' }]);
			expect(await crearProveedorDePrueba(tx)).toBeDefined();
		}));
});
