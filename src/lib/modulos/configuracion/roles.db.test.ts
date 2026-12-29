import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa } from '#lib/server/db/prueba-datos.ts';
import { roles, usuarios } from '#lib/server/db/schema/index.ts';
import {
	actualizarRolTx,
	crearRolTx,
	eliminarRolTx,
	guardarPermisosRolTx,
	listarRolesTx,
	permisosDeRolTx
} from './roles.server';

const claves = (filas: { modulo: string; accion: string }[]) =>
	filas.map((p) => `${p.modulo}.${p.accion}`).sort();

describe('roles', () => {
	it('el rol admin no se edita, renombra ni elimina, y su nombre no se puede repetir', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const admin = empresa.usuario.rol_id!;
			for (const intento of [
				() => guardarPermisosRolTx(tx, admin, []),
				() => actualizarRolTx(tx, admin, { nombre: 'otro' }),
				() => eliminarRolTx(tx, admin),
				() => crearRolTx(tx, { nombre: 'admin' })
			]) {
				await expect(intento()).rejects.toMatchObject({ status: 400 });
			}
			const { id } = await crearRolTx(tx, { nombre: 'ventas' });
			await expect(actualizarRolTx(tx, id, { nombre: 'admin' })).rejects.toMatchObject({
				status: 400
			});
		}));

	it('solo guarda permisos del catálogo y suma ver a lo que se concede', () =>
		conBaseDePrueba(async ({ tx }) => {
			const { id } = await crearRolTx(tx, { nombre: 'ventas' });
			await guardarPermisosRolTx(tx, id, [
				{ modulo: 'pedidos', accion: 'edit' },
				{ modulo: 'plataforma', accion: 'edit' }
			]);
			expect(claves(await permisosDeRolTx(tx, id))).toEqual(['pedidos.edit', 'pedidos.view']);
		}));

	it('no elimina un rol con usuarios', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { id } = await crearRolTx(tx, { nombre: 'ventas' });
			await tx.update(usuarios).set({ rol_id: id }).where(eq(usuarios.id, empresa.usuario.id));
			await expect(eliminarRolTx(tx, id)).rejects.toMatchObject({ status: 400 });
			const fila = (await listarRolesTx(tx)).find((rol) => rol.id === id);
			expect(fila).toMatchObject({ usuarios: 1, esAdministrador: false });
		}));

	it('no lee ni toca roles de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const { id } = await crearRolTx(tx, { nombre: 'ventas' });
				await guardarPermisosRolTx(tx, id, [{ modulo: 'pedidos', accion: 'view' }]);
				return id;
			});
			expect(await permisosDeRolTx(tx, otro)).toEqual([]);
			expect((await listarRolesTx(tx)).map((rol) => rol.id)).not.toContain(otro);
			for (const intento of [
				() => guardarPermisosRolTx(tx, otro, []),
				() => actualizarRolTx(tx, otro, { nombre: 'mio' }),
				() => eliminarRolTx(tx, otro)
			]) {
				await expect(intento()).rejects.toMatchObject({ status: 404 });
			}
			await comoEmpresa(tx, ajena, empresa, async () => {
				expect(await permisosDeRolTx(tx, otro)).toHaveLength(1);
				expect(await tx.select().from(roles).where(eq(roles.id, otro))).toHaveLength(1);
			});
		}));
});
