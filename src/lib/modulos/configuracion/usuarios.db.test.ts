import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { conBaseDePrueba, conDatosConfirmados } from '#lib/server/db/prueba.ts';
import { db, type Tx } from '#lib/server/db/index.ts';
import { empleados, sesiones, usuarios } from '#lib/server/db/schema/index.ts';
import {
	actualizarUsuarioTx,
	crearUsuarioTx,
	eliminarUsuarioTx,
	exigirReferenciasUsuarioTx,
	exigirUsuarioModificableTx,
	prepararCambiosUsuarioTx,
	vincularUsuarioEmpleadoTx
} from './usuarios.server';

const comun = { id: 0, es_plataforma: false };

async function crearOtro(tx: Tx, valores: Partial<typeof usuarios.$inferInsert> = {}) {
	const [usuario] = await tx
		.insert(usuarios)
		.values({ username: `otro-${crypto.randomUUID()}`, password_hash: '-', ...valores })
		.returning();
	return usuario;
}

async function crearEmpleado(tx: Tx) {
	const [empleado] = await tx
		.insert(empleados)
		.values({ nombre: 'Luis', apellido: 'Sol' })
		.returning();
	return empleado;
}

const empleadoDe = async (tx: Tx, id: number) =>
	(await tx.select().from(usuarios).where(eq(usuarios.id, id)))[0].empleado_id;

describe('usuarios', () => {
	it('solo otro usuario de plataforma puede modificar a uno de plataforma', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const comun = { es_plataforma: false };
			const plataforma = { es_plataforma: true };
			const { id } = empresa.usuario;
			await expect(exigirUsuarioModificableTx(tx, comun, id)).resolves.toBeUndefined();

			await tx.update(usuarios).set({ es_plataforma: true }).where(eq(usuarios.id, id));
			await expect(exigirUsuarioModificableTx(tx, comun, id)).rejects.toMatchObject({
				status: 403
			});
			await expect(exigirUsuarioModificableTx(tx, plataforma, id)).resolves.toBeUndefined();
		}));

	it('rechaza usuarios, roles y empleados de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			await expect(
				exigirUsuarioModificableTx(tx, { es_plataforma: true }, ajena.usuario.id)
			).rejects.toMatchObject({ status: 404 });
			await expect(
				exigirReferenciasUsuarioTx(tx, { rol_id: ajena.usuario.rol_id })
			).rejects.toMatchObject({ status: 404 });
			await expect(
				exigirReferenciasUsuarioTx(tx, { empleado_id: ajena.empleado.id })
			).rejects.toMatchObject({ status: 404 });
			await expect(
				exigirReferenciasUsuarioTx(tx, {
					rol_id: empresa.usuario.rol_id,
					empleado_id: empresa.empleado.id
				})
			).resolves.toBeUndefined();
		}));

	it('cambiar la clave de otro cierra sus sesiones; la propia o editar otros datos, no', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const { id } = empresa.usuario;
			await tx.insert(sesiones).values(
				[id, ajena.usuario.id].map((user_id) => ({
					id: crypto.randomUUID(),
					user_id,
					expires_at: new Date(Date.now() + 60_000)
				}))
			);
			const abiertas = async (usuarioId: number) =>
				(await tx.select().from(sesiones).where(eq(sesiones.user_id, usuarioId))).length;

			await actualizarUsuarioTx(tx, id + 1, id, { rol_id: null });
			await actualizarUsuarioTx(tx, id, id, { password_hash: 'propia' });
			expect(await abiertas(id)).toBe(1);

			await actualizarUsuarioTx(tx, id + 1, id, { password_hash: 'nueva' });
			expect(await abiertas(id)).toBe(0);
			expect(await abiertas(ajena.usuario.id)).toBe(1);
		}));

	it('un usuario común no cambia, borra ni desvincula a uno de plataforma', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const { id } = empresa.usuario;
			await tx.update(usuarios).set({ es_plataforma: true }).where(eq(usuarios.id, id));
			const libre = await crearEmpleado(tx);
			const otro = await crearOtro(tx);
			for (const intento of [
				() => prepararCambiosUsuarioTx(tx, comun, id, { username: 'x', password_hash: '1234' }),
				() => eliminarUsuarioTx(tx, comun, id),
				() => vincularUsuarioEmpleadoTx(tx, comun, libre.id, id),
				() => vincularUsuarioEmpleadoTx(tx, comun, empresa.empleado.id, null),
				() => vincularUsuarioEmpleadoTx(tx, comun, empresa.empleado.id, otro.id)
			]) {
				await expect(intento()).rejects.toMatchObject({ status: 403 });
			}
			expect(await empleadoDe(tx, id)).toBe(empresa.empleado.id);

			await vincularUsuarioEmpleadoTx(tx, { es_plataforma: true }, libre.id, id);
			expect(await empleadoDe(tx, id)).toBe(libre.id);
		}));

	it('no se elimina a sí mismo ni vincula usuarios o empleados de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const { id } = empresa.usuario;
			await expect(eliminarUsuarioTx(tx, { ...comun, id }, id)).rejects.toMatchObject({
				status: 400
			});
			await expect(eliminarUsuarioTx(tx, comun, ajena.usuario.id)).rejects.toMatchObject({
				status: 404
			});
			await expect(
				vincularUsuarioEmpleadoTx(tx, comun, empresa.empleado.id, ajena.usuario.id)
			).rejects.toMatchObject({ status: 404 });
			await expect(
				vincularUsuarioEmpleadoTx(tx, comun, ajena.empleado.id, id)
			).rejects.toMatchObject({ status: 404 });
			expect(await empleadoDe(tx, id)).toBe(empresa.empleado.id);
		}));

	it('crea con la clave cifrada y sin ser de plataforma, y no repite empleado', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const username = `nuevo-${crypto.randomUUID()}`;
			await crearUsuarioTx(tx, { username, password_hash: 'secreta' });
			const [creado] = await tx.select().from(usuarios).where(eq(usuarios.username, username));
			expect(creado.es_plataforma).toBe(false);
			expect(creado.password_hash).not.toBe('secreta');
			await expect(
				crearUsuarioTx(tx, {
					username: `${username}-2`,
					password_hash: 'secreta',
					empleado_id: empresa.empleado.id
				})
			).rejects.toMatchObject({ status: 400 });
		}));

	it('el nombre de usuario es único entre empresas', () =>
		conDatosConfirmados(async (una) => {
			await conDatosConfirmados(async () => {
				await expect(
					crearUsuarioTx(db, { username: una.usuario.username, password_hash: 'secreta' })
				).rejects.toMatchObject({ status: 400 });
			});
		}));
});
