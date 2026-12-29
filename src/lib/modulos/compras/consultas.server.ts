import { and, asc, desc, eq, ilike, isNotNull, ne, or, sql } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import { coincideInsumo } from '#lib/modulos/insumos/insumos.server.ts';
import {
	comprobantes_compra,
	contactos,
	controlaStockInsumo,
	insumo_proveedores,
	insumos,
	movimientos_insumos,
	orden_compra_lineas,
	ordenes_compra,
	proveedores,
	nombreInsumo,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import type { Moneda } from '#lib/utils/moneda.ts';
import { formatearOrdenCompra } from './tipos';

export async function proveedoresCompra(
	{ busqueda, incluir }: { busqueda: string; incluir?: number },
	ejecutor: Tx | typeof db = db
) {
	const termino = busqueda ? `%${busqueda}%` : null;
	return ejecutor
		.select({
			id: proveedores.id,
			razon_social: contactos.razon_social,
			cuit: contactos.cuit,
			condiciones_pago: proveedores.condiciones_pago
		})
		.from(proveedores)
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(
			termino
				? or(ilike(contactos.razon_social, termino), ilike(contactos.cuit, termino))
				: undefined
		)
		.orderBy(
			sql`${proveedores.id} = ${incluir ?? 0} desc`,
			desc(proveedores.activo),
			asc(contactos.razon_social)
		)
		.limit(50);
}

export async function insumosCompra(
	{ busqueda, proveedor_id }: { busqueda: string; proveedor_id?: number },
	veImportes: boolean,
	ejecutor: Tx | typeof db = db
) {
	const termino = busqueda.trim() ? `%${busqueda.trim()}%` : null;
	const ultima = sql`(select l.*, o.moneda from ${orden_compra_lineas} l join ${ordenes_compra} o on o.id = l.orden_compra_id where l.insumo_id = ${insumos}.id and o.estado <> 'cancelada' ${proveedor_id ? sql`and o.proveedor_id = ${proveedor_id}` : sql``} order by o.fecha desc, l.id desc limit 1)`;
	const filas = await ejecutor
		.select({
			id: insumos.id,
			codigo: insumos.codigo,
			nombre: nombreInsumo,
			unidad: unidadInsumo,
			costo_base:
				sql<number>`${insumos.costo_unitario} / (1 + ${insumos.flete_porcentaje} / 100)`.mapWith(
					Number
				),
			controla_stock: controlaStockInsumo,
			ultimo_precio: sql<
				number | null
			>`coalesce(${insumo_proveedores.ultimo_precio}, (select u.precio_unitario / u.factor from ${ultima} u))`.mapWith(
				(valor) => (valor === null ? null : Number(valor))
			),
			ultima_moneda: sql<Moneda | null>`case when ${insumo_proveedores.ultimo_precio} is not null then ${insumo_proveedores.moneda} else (select u.moneda from ${ultima} u) end`,
			ultima_presentacion_id: sql<
				number | null
			>`case when ${insumo_proveedores.presentacion_id} is not null or ${insumo_proveedores.ultima_compra} is not null then ${insumo_proveedores.presentacion_id} else (select u.presentacion_id from ${ultima} u) end`,
			codigo_proveedor: sql<
				string | null
			>`coalesce(${insumo_proveedores.codigo_proveedor}, (select u.codigo_proveedor from ${ultima} u))`,
			stock:
				sql<number>`(select coalesce(sum(case when m.tipo in ('ingreso', 'ajuste_entrada', 'transferencia_entrada') then m.cantidad else -m.cantidad end), 0) from ${movimientos_insumos} m where m.insumo_id = ${insumos}.id)`.mapWith(
					Number
				)
		})
		.from(insumos)
		.leftJoin(
			insumo_proveedores,
			and(
				eq(insumo_proveedores.insumo_id, insumos.id),
				eq(insumo_proveedores.proveedor_id, proveedor_id ?? 0)
			)
		)
		.where(
			and(
				eq(insumos.activo, true),
				termino
					? or(coincideInsumo(busqueda), ilike(insumo_proveedores.codigo_proveedor, termino))
					: proveedor_id
						? isNotNull(insumo_proveedores.id)
						: undefined
			)
		)
		.orderBy(sql`${insumo_proveedores.id} is not null desc`, asc(nombreInsumo))
		.limit(30);
	return veImportes
		? filas
		: filas.map((fila) => ({ ...fila, costo_base: 0, ultimo_precio: null }));
}

export async function ordenesDeProveedor(
	{ proveedor_id, incluir }: { proveedor_id: number; incluir?: number },
	ejecutor: Tx | typeof db = db
) {
	const filas = await ejecutor
		.select({
			id: ordenes_compra.id,
			numero: ordenes_compra.numero,
			fecha: ordenes_compra.fecha,
			moneda: ordenes_compra.moneda,
			total: ordenes_compra.total,
			estado: ordenes_compra.estado,
			facturado:
				sql<number>`coalesce((select sum((case when c.tipo like 'NC%' then -1 else 1 end) * (c.neto_gravado + c.no_gravado + c.exento)) from ${comprobantes_compra} c where c.orden_compra_id = ${ordenes_compra}.id and not c.anulado), 0)`.mapWith(
					Number
				)
		})
		.from(ordenes_compra)
		.where(
			and(
				eq(ordenes_compra.proveedor_id, proveedor_id),
				or(
					ne(ordenes_compra.estado, 'cancelada'),
					incluir ? eq(ordenes_compra.id, incluir) : undefined
				)
			)
		)
		.orderBy(desc(ordenes_compra.fecha))
		.limit(30);
	return filas.map((fila) => ({ ...fila, codigo: formatearOrdenCompra(fila.numero) }));
}
