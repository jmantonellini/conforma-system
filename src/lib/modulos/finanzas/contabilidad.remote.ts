import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import {
	cuentas_automaticas,
	cuentas_contables,
	movimientos_fondos
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import {
	LIBROS,
	ROLES_CONTABLES,
	TIPOS_CUENTA_CONTABLE,
	sumasYSaldos,
	type Asiento,
	type RolContable
} from './contabilidad';
import { asientoDe, asientosDe, cuentasImputables } from './contabilidad.server';
import { PLAN_BASICO } from './plan-basico';
import { CATEGORIAS_COMPRA, MOVIMIENTOS_MANUALES } from './tipos';

const POR_PAGINA = 50;

export const getPlanCuentas = query(async () => {
	await requirePermission('finanzas', 'view');
	const [cuentas, automaticas] = await Promise.all([
		db
			.select({
				id: cuentas_contables.id,
				codigo: cuentas_contables.codigo,
				nombre: cuentas_contables.nombre,
				tipo: cuentas_contables.tipo,
				padre_id: cuentas_contables.padre_id,
				imputable: cuentas_contables.imputable,
				categoria: cuentas_contables.categoria,
				activa: cuentas_contables.activa
			})
			.from(cuentas_contables)
			.orderBy(asc(cuentas_contables.orden), asc(cuentas_contables.codigo)),
		db.select().from(cuentas_automaticas)
	]);
	const porId = new Map(cuentas.map((c) => [c.id, c]));
	const nivel = (id: number | null): number => {
		const cuenta = id ? porId.get(id) : undefined;
		return cuenta ? 1 + nivel(cuenta.padre_id) : 0;
	};
	return cuentas.map((c) => ({
		...c,
		nivel: nivel(c.padre_id),
		roles: automaticas.filter((a) => a.cuenta_contable_id === c.id).map((a) => a.rol)
	}));
});

const CuentaContableSchema = v.object({
	id: v.optional(v.number()),
	codigo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el código'), v.maxLength(20)),
	nombre: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el nombre'), v.maxLength(100)),
	tipo: v.picklist(TIPOS_CUENTA_CONTABLE),
	padre_id: v.nullable(v.number()),
	categoria: v.nullable(v.picklist(CATEGORIAS_COMPRA)),
	activa: v.optional(v.boolean(), true)
});

export const guardarCuentaContable = command(CuentaContableSchema, async ({ id, ...data }) => {
	await requirePermission('finanzas', 'edit');
	await db.transaction(async (tx) => {
		const [repetida] = await tx
			.select({ id: cuentas_contables.id })
			.from(cuentas_contables)
			.where(
				and(
					eq(cuentas_contables.codigo, data.codigo),
					id ? ne(cuentas_contables.id, id) : undefined
				)
			);
		if (repetida) error(400, `Ya existe una cuenta con el código ${data.codigo}`);
		const [padre] = data.padre_id
			? await tx.select().from(cuentas_contables).where(eq(cuentas_contables.id, data.padre_id))
			: [];
		if (data.padre_id && (!padre || padre.imputable)) error(400, 'Elegí un grupo válido');
		if (padre && padre.id === id) error(400, 'Una cuenta no puede estar dentro de sí misma');
		const valores = { ...data, tipo: padre?.tipo ?? data.tipo };
		if (!id) {
			await tx.insert(cuentas_contables).values({
				...valores,
				orden: `${padre?.orden ?? ''}~${data.codigo}`
			});
			return;
		}
		const [actual] = await tx.select().from(cuentas_contables).where(eq(cuentas_contables.id, id));
		if (!actual) error(404, 'Cuenta no encontrada');
		if (!actual.imputable && actual.padre_id !== data.padre_id) {
			error(400, 'Un grupo no se puede mover');
		}
		await tx
			.update(cuentas_contables)
			.set({
				...valores,
				orden:
					actual.padre_id === data.padre_id ? actual.orden : `${padre?.orden ?? ''}~${data.codigo}`
			})
			.where(eq(cuentas_contables.id, id));
	});
	await getPlanCuentas().refresh();
});

const AutomaticaSchema = v.object({
	rol: v.picklist(ROLES_CONTABLES),
	cuenta_id: v.nullable(v.number())
});

export const guardarCuentaAutomatica = command(AutomaticaSchema, async ({ rol, cuenta_id }) => {
	await requirePermission('finanzas', 'edit');
	await db.transaction(async (tx) => {
		await tx.delete(cuentas_automaticas).where(eq(cuentas_automaticas.rol, rol));
		if (!cuenta_id) return;
		await cuentasImputables(tx, [cuenta_id]);
		await tx.insert(cuentas_automaticas).values({ rol, cuenta_contable_id: cuenta_id });
	});
	await getPlanCuentas().refresh();
});

export const crearPlanBasico = command(async () => {
	await requirePermission('finanzas', 'edit');
	await db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext('plan_cuentas'))`);
		const [existente] = await tx
			.select({ id: cuentas_contables.id })
			.from(cuentas_contables)
			.limit(1);
		if (existente) error(400, 'Ya hay un plan de cuentas cargado');
		const grupos = new Set(PLAN_BASICO.map((c) => c.padre));
		const ids = new Map<string, number>();
		const roles: { rol: RolContable; cuenta_contable_id: number }[] = [];
		for (const { padre, roles: propios = [], ...cuenta } of PLAN_BASICO) {
			const [{ id }] = await tx
				.insert(cuentas_contables)
				.values({
					...cuenta,
					orden: cuenta.codigo,
					imputable: !grupos.has(cuenta.codigo),
					padre_id: padre ? ids.get(padre) : null
				})
				.returning({ id: cuentas_contables.id });
			ids.set(cuenta.codigo, id);
			roles.push(...propios.map((rol) => ({ rol, cuenta_contable_id: id })));
		}
		await tx.insert(cuentas_automaticas).values(roles);
	});
	await getPlanCuentas().refresh();
});

const nombresDeCuentas = async () => {
	const filas = await db
		.select({
			id: cuentas_contables.id,
			codigo: cuentas_contables.codigo,
			nombre: cuentas_contables.nombre,
			tipo: cuentas_contables.tipo,
			orden: cuentas_contables.orden
		})
		.from(cuentas_contables);
	return new Map(filas.map((f) => [f.id, f]));
};

type Nombres = Awaited<ReturnType<typeof nombresDeCuentas>>;

const conNombres = ({ renglones, ...asiento }: Asiento, cuentas: Nombres) => ({
	...asiento,
	renglones: renglones.map((r) => {
		const cuenta = r.cuenta_id ? cuentas.get(r.cuenta_id) : undefined;
		return { ...r, codigo: cuenta?.codigo ?? null, nombre: cuenta?.nombre ?? null };
	})
});

const AsientoSchema = v.object({ libro: v.picklist(LIBROS), id: v.number() });

export const getAsiento = query(AsientoSchema, async ({ libro, id }) => {
	await requirePermission('finanzas', 'view');
	const [asiento, cuentas] = await Promise.all([asientoDe(libro, id), nombresDeCuentas()]);
	return asiento ? conNombres(asiento, cuentas) : null;
});

const DiarioSchema = v.object({
	periodo: v.string(),
	libros: v.optional(v.array(v.picklist(LIBROS))),
	pendientes: v.optional(v.boolean(), false),
	pagina: v.optional(v.pipe(v.number(), v.minValue(1)), 1),
	exportar: v.optional(v.boolean(), false)
});

export const getDiario = query(DiarioSchema, async (filtros) => {
	await requirePermission('finanzas', 'view');
	const [asientos, cuentas] = await Promise.all([
		asientosDe(filtros.periodo, filtros.libros?.length ? filtros.libros : LIBROS),
		nombresDeCuentas()
	]);
	const conProblemas = asientos.filter((a) => a.problemas.length);
	const visibles = filtros.pendientes ? conProblemas : asientos;
	const pagina = filtros.pagina;
	return {
		asientos: (filtros.exportar
			? visibles
			: visibles.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA)
		).map((a) => conNombres(a, cuentas)),
		total: visibles.length,
		pagina,
		paginas: Math.max(1, Math.ceil(visibles.length / POR_PAGINA)),
		pendientes: conProblemas.length,
		importados: asientos.filter((a) => a.importado).length,
		debe: redondearPrecio(
			visibles.reduce((s, a) => s + a.renglones.reduce((t, r) => t + r.debe, 0), 0)
		)
	};
});

export const getSumasYSaldos = query(v.string(), async (periodo) => {
	await requirePermission('finanzas', 'view');
	const [asientos, cuentas] = await Promise.all([asientosDe(periodo), nombresDeCuentas()]);
	const filas = sumasYSaldos(asientos)
		.map((s) => {
			const cuenta = s.cuenta_id ? cuentas.get(s.cuenta_id) : undefined;
			return {
				...s,
				codigo: cuenta?.codigo ?? null,
				nombre: cuenta?.nombre ?? 'Sin cuenta',
				tipo: cuenta?.tipo ?? null,
				orden: cuenta?.orden ?? '~~'
			};
		})
		.sort((a, b) => a.orden.localeCompare(b.orden));
	return { filas, importados: asientos.filter((a) => a.importado).length };
});

const MayorSchema = v.object({ periodo: v.string(), cuenta_id: v.number() });

export const getMayor = query(MayorSchema, async ({ periodo, cuenta_id }) => {
	await requirePermission('finanzas', 'view');
	const asientos = await asientosDe(periodo);
	let saldo = 0;
	const movimientos = asientos.flatMap((a) =>
		a.renglones
			.filter((r) => r.cuenta_id === cuenta_id)
			.map((r) => {
				saldo = redondearPrecio(saldo + r.debe - r.haber);
				return {
					clave: `${a.clave}-${r.debe ? 'debe' : 'haber'}`,
					fecha: a.fecha,
					libro: a.libro,
					concepto: a.concepto,
					enlace: a.enlace,
					debe: r.debe,
					haber: r.haber,
					saldo
				};
			})
	);
	return {
		movimientos,
		debe: redondearPrecio(movimientos.reduce((s, m) => s + m.debe, 0)),
		haber: redondearPrecio(movimientos.reduce((s, m) => s + m.haber, 0)),
		saldo
	};
});

export const asignarCuentaMovimiento = command(
	v.object({ id: v.number(), cuenta_id: v.number() }),
	async ({ id, cuenta_id }) => {
		await requirePermission('finanzas', 'edit');
		await db.transaction(async (tx) => {
			const [movimiento] = await tx
				.select()
				.from(movimientos_fondos)
				.where(eq(movimientos_fondos.id, id))
				.for('update');
			if (!movimiento) error(404, 'Movimiento no encontrado');
			if (!(MOVIMIENTOS_MANUALES as readonly string[]).includes(movimiento.tipo)) {
				error(400, 'La cuenta de este movimiento sale del comprobante');
			}
			await cuentasImputables(tx, [cuenta_id]);
			await tx
				.update(movimientos_fondos)
				.set({ cuenta_contable_id: cuenta_id })
				.where(eq(movimientos_fondos.id, id));
		});
		await getAsiento({ libro: 'tesoreria', id }).refresh();
	}
);
