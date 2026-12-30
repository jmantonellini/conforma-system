import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { describe, expect, it, vi } from 'vitest';
import { historialAuditoria } from '#lib/server/auditoria.ts';
import type { Tx } from '#lib/server/db/index.ts';
import { comoSede } from '#lib/server/db/prueba.ts';
import { comoEmpresa, conDb } from '#lib/server/db/prueba-datos.ts';
import { empleados, sedes, sesiones, usuarios } from '#lib/server/db/schema/index.ts';
import { fechaDesdeInput, fechaInput } from '#lib/utils/fechas.ts';
import { generarReporte } from '#lib/modulos/reportes/reportes.server.ts';
import { eliminarEstructuraTx, guardarEstructuraTx, listarEstructura } from './estructura.server';
import { EmpleadoPersonalSchema } from './personal.schema';
import {
	darDeBajaTx,
	guardarEmpleadoTx,
	listarEmpleados,
	obtenerEmpleado,
	opcionesPersonal,
	personasACargo,
	reincorporarTx
} from './personal.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

const ficha = (cambios: Partial<v.InferInput<typeof EmpleadoPersonalSchema>> = {}) =>
	v.parse(EmpleadoPersonalSchema, { nombre: 'Luis', apellido: 'Sol', ...cambios });

const enSede = (tx: Tx, nombre: string) =>
	tx
		.insert(sedes)
		.values({ nombre })
		.returning()
		.then(([sede]) => sede);

const actorDe = ({ usuario }: { usuario: { id: number } }) => ({
	id: usuario.id,
	es_plataforma: false
});

const activo = { activo: true };
const baja = (id: number, fecha: string, cambios = {}) => ({
	id,
	fecha,
	motivo: null,
	desactivar_usuario: false,
	...cambios
});

async function conAcceso(tx: Tx, empleado_id: number) {
	const [usuario] = await tx
		.insert(usuarios)
		.values({ username: `personal-${crypto.randomUUID()}`, password_hash: '-', empleado_id })
		.returning();
	await tx.insert(sesiones).values({
		id: crypto.randomUUID(),
		user_id: usuario.id,
		expires_at: new Date(Date.now() + 60_000)
	});
	const leer = async () =>
		(await tx.select().from(usuarios).where(eq(usuarios.id, usuario.id)))[0].activo;
	const abiertas = () => tx.select().from(sesiones).where(eq(sesiones.user_id, usuario.id));
	return { usuario, leer, abiertas };
}

describe('departamentos y puestos', () => {
	it('no repite nombres, renombra y cuenta solo a los activos', () =>
		conDb(async ({ tx, empresa }) => {
			const id = await guardarEstructuraTx(tx, 'puestos', { nombre: 'Operario', ...activo });
			await expect(
				guardarEstructuraTx(tx, 'puestos', { nombre: 'OPERARIO', ...activo })
			).rejects.toMatchObject({ status: 400 });
			await guardarEstructuraTx(tx, 'departamentos', { nombre: 'Operario', ...activo });
			await guardarEstructuraTx(tx, 'puestos', { id, nombre: 'operario', ...activo });

			await guardarEmpleadoTx(tx, ficha({ puesto_id: id }), actorDe(empresa));
			const deBaja = await guardarEmpleadoTx(tx, ficha({ puesto_id: id }), actorDe(empresa));
			await darDeBajaTx(tx, baja(deBaja, fechaInput()), actorDe(empresa));
			expect(await listarEstructura('puestos')).toEqual([
				{ id, nombre: 'operario', activo: true, empleados: 1 }
			]);
		}));

	it('no elimina lo que usa alguien, aunque esté de baja', () =>
		conDb(async ({ tx, empresa }) => {
			const id = await guardarEstructuraTx(tx, 'departamentos', { nombre: 'Taller', ...activo });
			const empleado = await guardarEmpleadoTx(
				tx,
				ficha({ departamento_id: id }),
				actorDe(empresa)
			);
			await darDeBajaTx(tx, baja(empleado, fechaInput()), actorDe(empresa));
			await expect(eliminarEstructuraTx(tx, 'departamentos', id)).rejects.toMatchObject({
				status: 400
			});
			await guardarEmpleadoTx(tx, ficha({ id: empleado }), actorDe(empresa));
			await eliminarEstructuraTx(tx, 'departamentos', id);
			expect(await listarEstructura('departamentos')).toEqual([]);
		}));

	it('cada empresa tiene los suyos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const id = await comoEmpresa(tx, ajena, empresa, () =>
				guardarEstructuraTx(tx, 'puestos', { nombre: 'Operario', ...activo })
			);
			await guardarEstructuraTx(tx, 'puestos', { nombre: 'Operario', ...activo });
			await expect(
				guardarEstructuraTx(tx, 'puestos', { id, nombre: 'Otro', ...activo })
			).rejects.toMatchObject({ status: 404 });
		}));
});

describe('ficha del empleado', () => {
	it('guarda, conserva las fechas y registra qué cambió', () =>
		conDb(async ({ tx, empresa }) => {
			const puesto_id = await guardarEstructuraTx(tx, 'puestos', {
				nombre: 'Operario',
				...activo
			});
			const datos = { legajo: '12', fecha_ingreso: '2026-03-01', fecha_nacimiento: '1990-06-15' };
			const id = await guardarEmpleadoTx(tx, ficha(datos), actorDe(empresa));
			const creado = await obtenerEmpleado(id);
			expect(fechaInput(creado.fecha_ingreso!)).toBe('2026-03-01');
			expect(fechaInput(creado.fecha_nacimiento!)).toBe('1990-06-15');

			await guardarEmpleadoTx(
				tx,
				ficha({ ...datos, id, puesto_id, jefe_id: empresa.empleado.id, horas_semanales: 44 }),
				actorDe(empresa)
			);
			await guardarEmpleadoTx(
				tx,
				ficha({ ...datos, id, puesto_id, jefe_id: empresa.empleado.id, horas_semanales: 44 }),
				actorDe(empresa)
			);
			expect(await obtenerEmpleado(id)).toMatchObject({ puesto: 'Operario', jefe: 'Ana Paz' });
			const historial = await historialAuditoria('empleado', [id]);
			expect(historial.map(({ titulo, detalle }) => [titulo, detalle])).toEqual(
				expect.arrayContaining([
					['Alta', 'Ingreso: 01/03/2026'],
					[
						'Datos editados',
						'Puesto: — → Operario\nResponsable: — → Ana Paz\nHoras semanales: — → 44'
					]
				])
			);
			expect(historial).toHaveLength(2);
		}));

	it('rechaza referencias de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const suyos = await comoEmpresa(tx, ajena, empresa, async () => ({
				departamento_id: await guardarEstructuraTx(tx, 'departamentos', { nombre: 'A', ...activo }),
				puesto_id: await guardarEstructuraTx(tx, 'puestos', { nombre: 'B', ...activo })
			}));
			for (const cambios of [
				{ departamento_id: suyos.departamento_id },
				{ puesto_id: suyos.puesto_id },
				{ jefe_id: ajena.empleado.id },
				{ id: ajena.empleado.id }
			]) {
				await expect(guardarEmpleadoTx(tx, ficha(cambios), actorDe(empresa))).rejects.toMatchObject(
					{ status: 404 }
				);
			}
			await expect(obtenerEmpleado(ajena.empleado.id)).rejects.toMatchObject({ status: 404 });
			await expect(
				darDeBajaTx(tx, baja(ajena.empleado.id, fechaInput()), actorDe(empresa))
			).rejects.toMatchObject({ status: 404 });
		}));

	it('nadie depende de sí mismo ni de alguien a su cargo', () =>
		conDb(async ({ tx, empresa }) => {
			const actor = actorDe(empresa);
			const jefa = empresa.empleado.id;
			const encargado = await guardarEmpleadoTx(tx, ficha({ jefe_id: jefa }), actor);
			const operario = await guardarEmpleadoTx(tx, ficha({ jefe_id: encargado }), actor);
			const conJefe = (jefe_id: number) =>
				guardarEmpleadoTx(tx, ficha({ id: jefa, nombre: 'Ana', jefe_id }), actor);
			await expect(conJefe(jefa)).rejects.toMatchObject({ status: 400 });
			await expect(conJefe(operario)).rejects.toMatchObject({ status: 400 });
			await guardarEmpleadoTx(tx, ficha({ id: operario, jefe_id: jefa }), actor);
			expect((await personasACargo(jefa)).map(({ id }) => id).sort()).toEqual(
				[encargado, operario].sort()
			);
		}));

	it('avisa quién tiene el legajo o el DNI repetido, aunque esté de baja', () =>
		conDb(async ({ tx, empresa }) => {
			const actor = actorDe(empresa);
			const id = await guardarEmpleadoTx(tx, ficha({ legajo: '7', dni: '30111222' }), actor);
			await guardarEmpleadoTx(tx, ficha({ id, legajo: '7', dni: '30111222' }), actor);
			await darDeBajaTx(tx, baja(id, fechaInput()), actor);
			await expect(guardarEmpleadoTx(tx, ficha({ legajo: '7' }), actor)).rejects.toMatchObject({
				status: 400,
				body: { message: 'Ya tiene el legajo 7 Luis Sol, que está de baja' }
			});
			await expect(guardarEmpleadoTx(tx, ficha({ dni: '30111222' }), actor)).rejects.toMatchObject({
				status: 400
			});
		}));
});

describe('baja y reingreso', () => {
	it('la baja lo saca de las opciones y cierra su acceso si se pide', () =>
		conDb(async ({ tx, empresa }) => {
			const actor = actorDe(empresa);
			const id = await guardarEmpleadoTx(tx, ficha({ fecha_ingreso: '2026-03-01' }), actor);
			const { usuario, leer, abiertas } = await conAcceso(tx, id);

			await expect(darDeBajaTx(tx, baja(id, '2026-02-28'), actor)).rejects.toMatchObject({
				status: 400
			});
			await darDeBajaTx(tx, baja(id, '2026-05-10'), actor);
			expect(await leer()).toBe(true);
			await darDeBajaTx(
				tx,
				baja(id, '2026-05-11', { motivo: 'Renuncia', desactivar_usuario: true }),
				actor
			);
			expect(await leer()).toBe(false);
			expect(await abiertas()).toEqual([]);
			expect((await opcionesPersonal()).jefes.map((jefe) => jefe.id)).not.toContain(id);
			expect((await historialAuditoria('empleado', [id])).map((h) => h.detalle)).toContain(
				`Corregida: 11/05/2026 · Renuncia\nUsuario ${usuario.username} desactivado`
			);
			await expect(
				guardarEmpleadoTx(tx, ficha({ id, fecha_ingreso: '2026-06-01' }), actor)
			).rejects.toMatchObject({ status: 400 });
		}));

	it('no desactiva el usuario propio ni uno de plataforma', () =>
		conDb(async ({ tx, empresa }) => {
			const actor = actorDe(empresa);
			const pedido = { desactivar_usuario: true };
			await expect(
				darDeBajaTx(tx, baja(empresa.empleado.id, fechaInput(), pedido), actor)
			).rejects.toMatchObject({ status: 400 });
			const id = await guardarEmpleadoTx(tx, ficha(), actor);
			const { usuario } = await conAcceso(tx, id);
			await tx.update(usuarios).set({ es_plataforma: true }).where(eq(usuarios.id, usuario.id));
			await expect(darDeBajaTx(tx, baja(id, fechaInput(), pedido), actor)).rejects.toMatchObject({
				status: 403
			});
		}));

	it('el reingreso empieza un período nuevo y guarda el anterior en el historial', () =>
		conDb(async ({ tx, empresa }) => {
			const actor = actorDe(empresa);
			const id = await guardarEmpleadoTx(tx, ficha({ fecha_ingreso: '2025-03-01' }), actor);
			const volver = (fecha: string | null, activar_usuario = false) =>
				reincorporarTx(tx, { id, fecha, activar_usuario }, actor);
			await expect(volver('2026-06-01')).rejects.toMatchObject({ status: 400 });
			const { leer } = await conAcceso(tx, id);
			await darDeBajaTx(
				tx,
				baja(id, '2026-05-10', { motivo: 'Renuncia', desactivar_usuario: true }),
				actor
			);
			await expect(volver('2026-05-09')).rejects.toMatchObject({ status: 400 });
			await volver('2026-06-01', true);
			const empleado = await obtenerEmpleado(id);
			expect(empleado).toMatchObject({ activo: true, fecha_baja: null, motivo_baja: null });
			expect(fechaInput(empleado.fecha_ingreso!)).toBe('2026-06-01');
			expect(await leer()).toBe(true);
			expect((await historialAuditoria('empleado', [id])).map((h) => h.detalle)).toContainEqual(
				expect.stringContaining('ingresó 01/03/2025, baja 10/05/2026, Renuncia')
			);
		}));

	it('una baja por error se deshace sin tocar el ingreso', () =>
		conDb(async ({ tx, empresa }) => {
			const actor = actorDe(empresa);
			const id = await guardarEmpleadoTx(tx, ficha({ fecha_ingreso: '2025-03-01' }), actor);
			await darDeBajaTx(tx, baja(id, '2026-05-10'), actor);
			await reincorporarTx(tx, { id, fecha: null, activar_usuario: false }, actor);
			const empleado = await obtenerEmpleado(id);
			expect(empleado.activo).toBe(true);
			expect(fechaInput(empleado.fecha_ingreso!)).toBe('2025-03-01');
		}));
});

describe('listado y reporte', () => {
	async function poblar(tx: Tx, empresa: Parameters<typeof actorDe>[0]) {
		const actor = actorDe(empresa);
		const departamento_id = await guardarEstructuraTx(tx, 'departamentos', {
			nombre: 'Operaciones',
			...activo
		});
		const crear = (cambios: Parameters<typeof ficha>[0]) =>
			guardarEmpleadoTx(tx, ficha(cambios), actor);
		const zeta = await crear({
			apellido: 'Zeta',
			legajo: '9',
			zona: 'Norte, centro',
			departamento_id,
			fecha_ingreso: '2026-03-31'
		});
		const alba = await crear({ apellido: 'Alba', legajo: '10', fecha_ingreso: '2025-01-01' });
		const ruiz = await crear({ apellido: 'Ruiz', departamento_id, fecha_ingreso: '2025-01-01' });
		await darDeBajaTx(tx, baja(ruiz, '2026-03-01', { motivo: 'Renuncia' }), actor);
		return { zeta, alba, ruiz, departamento_id };
	}

	it('filtra, busca y ordena', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { zeta, alba, ruiz, departamento_id } = await poblar(tx, empresa);
			await comoEmpresa(tx, ajena, empresa, () => poblar(tx, ajena));
			const ids = async (filtros: Parameters<typeof listarEmpleados>[0]) =>
				(await listarEmpleados(filtros)).data.map((fila) => fila.id);
			const ana = empresa.empleado.id;
			expect(await ids({})).toEqual([alba, ana, zeta]);
			expect(await ids({ estado: 'bajas' })).toEqual([ruiz]);
			expect(await ids({ estado: 'todos', departamentos: [departamento_id] })).toEqual([
				ruiz,
				zeta
			]);
			expect(await ids({ zonas: ['Norte centro'] })).toEqual([zeta]);
			expect(await ids({ search: 'zeta luis' })).toEqual([zeta]);
			expect(await ids({ sort: 'legajo' })).toEqual([zeta, alba, ana]);
			expect(await ids({ ingreso: '2026-03-31_2026-03-31' })).toEqual([zeta]);
			expect(await listarEmpleados({ limit: 2 })).toMatchObject({ total: 3, totalPages: 2 });
		}));

	it('el reporte muestra las altas y bajas de la empresa en el período', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			await poblar(tx, empresa);
			await comoEmpresa(tx, ajena, empresa, () => poblar(tx, ajena));
			await tx
				.update(empleados)
				.set({ fecha_ingreso: fechaDesdeInput('2024-01-01') })
				.where(eq(empleados.id, empresa.empleado.id));
			const reporte = await generarReporte(
				'personal',
				{ desde: '2026-03-01', hasta: '2026-03-31' },
				false
			);
			const valores = Object.fromEntries(reporte.indicadores.map((i) => [i.etiqueta, i.valor]));
			expect(valores).toMatchObject({ 'Plantel al cierre': 3, Altas: 1, Bajas: 1 });
			expect(valores['Rotación']).toBeCloseTo(1 / 3);
			const tabla = (titulo: string) => reporte.tablas.find((t) => t.titulo === titulo)?.filas;
			expect(tabla('Altas')).toEqual([
				{
					empleado: 'Luis Zeta',
					departamento: 'Operaciones',
					puesto: null,
					ingreso: '31/03/2026'
				}
			]);
			expect(tabla('Bajas')).toMatchObject([
				{ empleado: 'Luis Ruiz', baja: '01/03/2026', motivo: 'Renuncia' }
			]);
			const puntos = reporte.series[0].puntos.filter((punto) => punto.valor);
			expect(puntos.map((punto) => punto.clave)).toEqual(['2026-03-31']);
		}));
});

describe('personal por sede', () => {
	it('quien está limitado da de alta en su sede y no toca empleados de otra', () =>
		conDb(async ({ tx, empresa }) => {
			const venado = await enSede(tx, 'Venado');
			const cordoba = await enSede(tx, 'Córdoba');
			const ajeno = await guardarEmpleadoTx(tx, ficha({ sede_id: venado.id }), actorDe(empresa));
			await comoSede(tx, cordoba.id, async () => {
				const id = await guardarEmpleadoTx(tx, ficha(), actorDe(empresa));
				expect(await obtenerEmpleado(id)).toMatchObject({ sede: 'Córdoba' });
				await expect(
					guardarEmpleadoTx(tx, ficha({ id: ajeno }), actorDe(empresa))
				).rejects.toMatchObject({ status: 404 });
				await expect(
					darDeBajaTx(tx, baja(ajeno, '2026-05-01'), actorDe(empresa))
				).rejects.toMatchObject({ status: 404 });
			});
		}));
});
