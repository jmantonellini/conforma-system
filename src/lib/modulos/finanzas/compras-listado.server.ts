import type { AnyColumn, SQL } from 'drizzle-orm';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { comprobantes_compra, contactos, proveedores } from '#lib/server/db/schema/index.ts';
import { condicionPeriodo, ordenSegun } from '#lib/server/listados.ts';
import type { Moneda } from '#lib/utils/moneda.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import {
	anticiposPorProveedor,
	deudasPorProveedor,
	esCredito,
	saldoComprobante,
	saldosDeComprobantes
} from './compras.server';
import {
	formatearComprobante,
	type CategoriaCompra,
	type OrdenCompras,
	type TIPOS_COMPROBANTE_COMPRA
} from './tipos';

const LIMITE_SELECTOR = 1000;

export const datosProveedor = {
	id: proveedores.id,
	contacto_id: proveedores.contacto_id,
	razon_social: contactos.razon_social,
	cuit: contactos.cuit,
	condicion_iva: proveedores.condicion_iva,
	regimen_ganancias: proveedores.regimen_ganancias,
	excluido_ganancias: proveedores.excluido_ganancias,
	plazo_pago_dias: proveedores.plazo_pago_dias,
	categoria_gasto: proveedores.categoria_gasto,
	cbu: proveedores.cbu,
	alias: proveedores.alias,
	email: contactos.email,
	telefono: contactos.telefono
};

export async function proveedoresConSaldo(busqueda: string, incluir?: number) {
	const termino = busqueda ? `%${busqueda}%` : null;
	const { pagos, saldo, conSaldo } = saldosDeComprobantes(db);
	const deuda = db.$with('deuda').as(
		db
			.select({
				proveedor_id: comprobantes_compra.proveedor_id,
				saldo: sql<number>`sum(case when ${esCredito} then -${saldo} else ${saldo} end)`.as('saldo')
			})
			.from(comprobantes_compra)
			.leftJoin(pagos, eq(pagos.comprobante_id, comprobantes_compra.id))
			.where(and(conSaldo, eq(comprobantes_compra.moneda, 'ARS')))
			.groupBy(comprobantes_compra.proveedor_id)
	);
	return db
		.with(pagos, deuda)
		.select({
			...datosProveedor,
			saldo: sql<number>`coalesce(${deuda.saldo}, 0)`.mapWith(Number)
		})
		.from(proveedores)
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.leftJoin(deuda, eq(deuda.proveedor_id, proveedores.id))
		.where(
			termino
				? sql`(${contactos.razon_social} ilike ${termino} or ${contactos.cuit} ilike ${termino})`
				: incluir
					? sql`(${proveedores.activo} or ${proveedores.id} = ${incluir})`
					: eq(proveedores.activo, true)
		)
		.orderBy(
			sql`${proveedores.id} = ${incluir ?? 0} desc`,
			desc(proveedores.activo),
			sql`coalesce(${deuda.saldo}, 0) > 0.009 desc`,
			asc(contactos.razon_social)
		)
		.limit(LIMITE_SELECTOR);
}

export const columnasComprobante = {
	id: comprobantes_compra.id,
	tipo: comprobantes_compra.tipo,
	punto_venta: comprobantes_compra.punto_venta,
	numero: comprobantes_compra.numero,
	fecha: comprobantes_compra.fecha,
	fecha_vencimiento: comprobantes_compra.fecha_vencimiento,
	moneda: comprobantes_compra.moneda,
	total: comprobantes_compra.total,
	neto_gravado: comprobantes_compra.neto_gravado,
	no_gravado: comprobantes_compra.no_gravado,
	exento: comprobantes_compra.exento,
	categoria: comprobantes_compra.categoria,
	descripcion: comprobantes_compra.descripcion,
	anulado: comprobantes_compra.anulado,
	saldo: saldoComprobante
};

export const conCodigo = <
	T extends {
		tipo: (typeof TIPOS_COMPROBANTE_COMPRA)[number];
		punto_venta: number | null;
		numero: number | null;
	}
>(
	fila: T
) => ({ ...fila, codigo: formatearComprobante(fila.tipo, fila.punto_venta, fila.numero) });

export type FiltrosComprobantes = {
	busqueda: string;
	estado: 'todos' | 'pendientes' | 'vencidos';
	categorias?: CategoriaCompra[];
	monedas?: Moneda[];
	fecha?: string;
	sort?: OrdenCompras;
	direction: 'asc' | 'desc';
	exportar?: boolean;
	pagina: number;
};

export async function listarComprobantes(filtros: FiltrosComprobantes) {
	const { busqueda, estado, pagina } = filtros;
	const { pagos, saldo, conSaldo } = saldosDeComprobantes(db);
	const limite = filtros.exportar ? 20000 : 50;
	const termino = busqueda ? `%${busqueda}%` : null;
	const condicion = and(
		termino
			? sql`(${contactos.razon_social} ilike ${termino} or ${comprobantes_compra.descripcion} ilike ${termino} or ${comprobantes_compra.numero}::text like ${termino})`
			: undefined,
		estado !== 'todos' ? conSaldo : undefined,
		estado === 'vencidos' ? sql`${comprobantes_compra.fecha_vencimiento} < now()` : undefined,
		filtros.categorias?.length
			? inArray(comprobantes_compra.categoria, filtros.categorias)
			: undefined,
		filtros.monedas?.length ? inArray(comprobantes_compra.moneda, filtros.monedas) : undefined,
		condicionPeriodo(comprobantes_compra.fecha, filtros.fecha)
	);
	const columnasOrden: Record<OrdenCompras, (AnyColumn | SQL)[]> = {
		fecha: [comprobantes_compra.fecha],
		comprobante: [
			comprobantes_compra.tipo,
			comprobantes_compra.punto_venta,
			comprobantes_compra.numero
		],
		proveedor: [sql`lower(${contactos.razon_social})`],
		total: [comprobantes_compra.total],
		saldo: [saldo]
	};
	const [filas, [{ total }], [totales]] = await Promise.all([
		db
			.with(pagos)
			.select({
				...columnasComprobante,
				saldo,
				proveedor_id: comprobantes_compra.proveedor_id,
				proveedor: contactos.razon_social
			})
			.from(comprobantes_compra)
			.leftJoin(pagos, eq(pagos.comprobante_id, comprobantes_compra.id))
			.innerJoin(proveedores, eq(proveedores.id, comprobantes_compra.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(condicion)
			.orderBy(
				...(ordenSegun(columnasOrden, filtros.sort, filtros.direction) ?? []),
				desc(comprobantes_compra.fecha),
				desc(comprobantes_compra.id)
			)
			.limit(limite)
			.offset((pagina - 1) * limite),
		db
			.with(pagos)
			.select({ total: sql<number>`count(*)`.mapWith(Number) })
			.from(comprobantes_compra)
			.leftJoin(pagos, eq(pagos.comprobante_id, comprobantes_compra.id))
			.innerJoin(proveedores, eq(proveedores.id, comprobantes_compra.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(condicion),
		db
			.with(pagos)
			.select({
				pendiente:
					sql<number>`coalesce(sum(case when ${esCredito} then -${saldo} else ${saldo} end) filter (where ${comprobantes_compra.moneda} = 'ARS'), 0)`.mapWith(
						Number
					),
				vencido:
					sql<number>`coalesce(sum(${saldo}) filter (where ${comprobantes_compra.moneda} = 'ARS' and not (${esCredito}) and ${comprobantes_compra.fecha_vencimiento} < now()), 0)`.mapWith(
						Number
					),
				proximos:
					sql<number>`coalesce(sum(${saldo}) filter (where ${comprobantes_compra.moneda} = 'ARS' and not (${esCredito}) and ${comprobantes_compra.fecha_vencimiento} between now() and now() + interval '7 days'), 0)`.mapWith(
						Number
					)
			})
			.from(comprobantes_compra)
			.leftJoin(pagos, eq(pagos.comprobante_id, comprobantes_compra.id))
			.where(conSaldo)
	]);
	return {
		data: filas.map(conCodigo),
		total,
		paginas: Math.max(1, Math.ceil(total / limite)),
		pagina,
		totales
	};
}

export async function cuentasDeProveedores(busqueda: string) {
	const termino = busqueda ? `%${busqueda}%` : null;
	const [deudas, anticipos] = await Promise.all([
		deudasPorProveedor(db),
		anticiposPorProveedor(db)
	]);
	type Fila = {
		proveedor_id: number;
		saldo: Record<Moneda, number>;
		vencido: number;
		comprobantes: number;
		proximo_vencimiento: Date | null;
	};
	const filas = new Map<number, Fila>();
	const fila = (id: number) => {
		if (!filas.has(id)) {
			filas.set(id, {
				proveedor_id: id,
				saldo: { USD: 0, ARS: 0 },
				vencido: 0,
				comprobantes: 0,
				proximo_vencimiento: null
			});
		}
		return filas.get(id)!;
	};
	for (const d of deudas) {
		const f = fila(d.proveedor_id);
		f.saldo[d.moneda] += d.saldo;
		f.vencido += d.moneda === 'ARS' ? d.vencido : 0;
		f.comprobantes += d.comprobantes;
		const fecha = d.proximo_vencimiento ? new Date(d.proximo_vencimiento) : null;
		if (fecha && (!f.proximo_vencimiento || fecha < f.proximo_vencimiento)) {
			f.proximo_vencimiento = fecha;
		}
	}
	for (const a of anticipos) fila(a.proveedor_id).saldo[a.moneda] -= a.saldo;
	const ids = [...filas.keys()];
	if (!ids.length) return [];
	const nombres = await db
		.select({ id: proveedores.id, razon_social: contactos.razon_social, cuit: contactos.cuit })
		.from(proveedores)
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(
			and(
				inArray(proveedores.id, ids),
				termino ? sql`${contactos.razon_social} ilike ${termino}` : undefined
			)
		);
	return nombres
		.map((p) => {
			const f = filas.get(p.id)!;
			return {
				...f,
				proveedor: p.razon_social,
				cuit: p.cuit,
				saldo: { USD: redondearPrecio(f.saldo.USD), ARS: redondearPrecio(f.saldo.ARS) }
			};
		})
		.filter((f) => Math.abs(f.saldo.ARS) >= 0.01 || Math.abs(f.saldo.USD) >= 0.01)
		.sort((a, b) => b.saldo.ARS - a.saldo.ARS || b.saldo.USD - a.saldo.USD);
}
