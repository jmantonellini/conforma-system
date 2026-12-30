import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { describe, expect, it, vi } from 'vitest';
import { comoEmpresa, conDb, crearFacturaDePrueba } from '#lib/server/db/prueba-datos.ts';
import { depositos, empleados } from '#lib/server/db/schema/index.ts';
import { guardarDepositoTx, listarDepositosTx } from '#lib/modulos/insumos/depositos.server.ts';
import { EmpleadoPersonalSchema } from '#lib/modulos/personal/personal.schema.ts';
import {
	guardarEmpleadoTx,
	listarEmpleados,
	obtenerEmpleado
} from '#lib/modulos/personal/personal.server.ts';
import { SedeSchema } from './sedes.schema';
import { eliminarSedeTx, guardarSedeTx, listarSedes, opcionesSedes } from './sedes.server';
import { listarUsuariosTx } from './usuarios.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

const sede = (nombre: string, cambios = {}) => v.parse(SedeSchema, { nombre, ...cambios });

describe('sedes', () => {
	it('no repite nombre ni punto de venta, y otra empresa puede usar los mismos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const venado = sede('Venado', { punto_venta: 5 });
			const deOtra = await comoEmpresa(tx, ajena, empresa, () => guardarSedeTx(tx, venado));
			const id = await guardarSedeTx(tx, venado);
			await guardarSedeTx(tx, { ...venado, id, direccion: 'Mitre 1' });
			await guardarSedeTx(tx, sede('Sin facturar'));
			await guardarSedeTx(tx, sede('Tampoco'));
			await expect(guardarSedeTx(tx, sede('VENADO'))).rejects.toMatchObject({
				body: { message: 'Ya hay una sede llamada VENADO' }
			});
			await expect(guardarSedeTx(tx, sede('Córdoba', { punto_venta: 5 }))).rejects.toMatchObject({
				body: { message: 'El punto de venta 5 ya es de Venado' }
			});
			await expect(guardarSedeTx(tx, { ...sede('X'), id: deOtra })).rejects.toMatchObject({
				status: 404
			});
			await expect(eliminarSedeTx(tx, deOtra)).rejects.toMatchObject({ status: 404 });
			expect(await opcionesSedes(tx)).toHaveLength(3);
		}));

	it('agrupa depósitos y empleados, y el usuario hereda la sede de su empleado', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const id = await guardarSedeTx(tx, sede('Venado'));
			const deOtra = await comoEmpresa(tx, ajena, empresa, () => guardarSedeTx(tx, sede('Ajena')));
			const actor = { id: empresa.usuario.id, es_plataforma: false };
			const deposito = { codigo: 'CEN', nombre: 'Central', direccion: null, activo: true };
			const ficha = (sede_id: number | null) =>
				v.parse(EmpleadoPersonalSchema, {
					id: empresa.empleado.id,
					nombre: 'Luis',
					apellido: 'Sol',
					sede_id
				});
			await expect(
				guardarDepositoTx(tx, empresa.deposito.id, { ...deposito, sede_id: deOtra })
			).rejects.toMatchObject({ status: 404 });
			await expect(guardarEmpleadoTx(tx, ficha(deOtra), actor)).rejects.toMatchObject({
				status: 404
			});

			await guardarDepositoTx(tx, empresa.deposito.id, { ...deposito, sede_id: id });
			await guardarEmpleadoTx(tx, ficha(id), actor);
			expect(await listarSedes(tx)).toMatchObject([
				{ id, nombre: 'Venado', depositos: ['Central'], empleados: 1 }
			]);
			expect((await listarDepositosTx(tx))[0].sede).toBe('Venado');
			expect((await obtenerEmpleado(empresa.empleado.id)).sede).toBe('Venado');
			expect((await listarEmpleados({ sedes: [id] })).total).toBe(1);
			expect((await listarEmpleados({ sedes: [deOtra] })).total).toBe(0);
			expect((await listarUsuariosTx(tx))[0].sede).toBe('Venado');
		}));

	it('solo se elimina si nada la usa', () =>
		conDb(async ({ tx, empresa }) => {
			const id = await guardarSedeTx(tx, sede('Venado', { punto_venta: 5 }));
			const enUso = () => expect(eliminarSedeTx(tx, id)).rejects.toMatchObject({ status: 400 });
			await tx.update(depositos).set({ sede_id: id });
			await enUso();
			await tx.update(depositos).set({ sede_id: null });
			await tx.update(empleados).set({ sede_id: id }).where(eq(empleados.id, empresa.empleado.id));
			await enUso();
			await tx.update(empleados).set({ sede_id: null });
			await crearFacturaDePrueba(tx, empresa.cliente.id, { punto_venta: 5 });
			await enUso();
			await guardarSedeTx(tx, { ...sede('Venado', { punto_venta: 6 }), id });
			await eliminarSedeTx(tx, id);
			expect(await listarSedes(tx)).toEqual([]);
		}));
});
