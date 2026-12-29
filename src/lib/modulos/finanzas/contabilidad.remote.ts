import { command, query } from '$app/server';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import { cuentas_automaticas, cuentas_contables } from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import {
	LIBROS,
	ROLES_CONTABLES,
	TIPOS_CUENTA_CONTABLE,
	sumasYSaldos,
	type Asiento,
	ordenarPlan
} from './contabilidad';
import {
	asientoDe,
	asientosDe,
	asignarCuentaMovimientoTx,
	crearPlanBasicoTx,
	guardarCuentaAutomaticaTx,
	guardarCuentaContableTx
} from './contabilidad.server';
import { CATEGORIAS_COMPRA } from './tipos';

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
				activa: cuentas_contables.activa,
				orden: cuentas_contables.orden
			})
			.from(cuentas_contables),
		db.select().from(cuentas_automaticas)
	]);
	return ordenarPlan(cuentas).map(({ orden: _orden, ...c }) => ({
		...c,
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

export const guardarCuentaContable = command(CuentaContableSchema, async (data) => {
	await requirePermission('finanzas', 'edit');
	await db.transaction((tx) => guardarCuentaContableTx(tx, data));
	await getPlanCuentas().refresh();
});

const AutomaticaSchema = v.object({
	rol: v.picklist(ROLES_CONTABLES),
	cuenta_id: v.nullable(v.number())
});

export const guardarCuentaAutomatica = command(AutomaticaSchema, async (data) => {
	await requirePermission('finanzas', 'edit');
	await db.transaction((tx) => guardarCuentaAutomaticaTx(tx, data));
	await getPlanCuentas().refresh();
});

export const crearPlanBasico = command(async () => {
	await requirePermission('finanzas', 'edit');
	await db.transaction(crearPlanBasicoTx);
	await getPlanCuentas().refresh();
});

const nombresDeCuentas = async () => {
	const filas = await db
		.select({
			id: cuentas_contables.id,
			codigo: cuentas_contables.codigo,
			nombre: cuentas_contables.nombre,
			tipo: cuentas_contables.tipo,
			padre_id: cuentas_contables.padre_id,
			orden: cuentas_contables.orden
		})
		.from(cuentas_contables);
	return new Map(ordenarPlan(filas).map((f, posicion) => [f.id, { ...f, posicion }]));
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
				posicion: cuenta?.posicion ?? Infinity
			};
		})
		.sort((a, b) => a.posicion - b.posicion);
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
	async (data) => {
		await requirePermission('finanzas', 'edit');
		await db.transaction((tx) => asignarCuentaMovimientoTx(tx, data));
		await getAsiento({ libro: 'tesoreria', id: data.id }).refresh();
	}
);
