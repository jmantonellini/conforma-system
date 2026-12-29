import { command, query } from '$app/server';
import { and, asc, desc, eq, ilike, isNotNull, ne, or, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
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
import {
	ocultar,
	puedeVerImportes,
	requireImportes,
	requirePermission,
	tienePermiso
} from '#lib/server/auth/permissions.ts';
import { direction } from '#lib/server/listados.ts';
import { MONEDAS, type Moneda } from '#lib/utils/moneda.ts';
import { dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import { listarOrdenesCompra, obtenerOrdenCompra } from './compras.server';
import {
	ENTREGAS_COMPRA,
	ESTADOS_ORDEN_COMPRA,
	ORDEN_ORDENES_COMPRA,
	formatearOrdenCompra
} from './tipos';

import { ACCIONES_ORDEN_COMPRA, OrdenSchema, RecepcionCompraSchema } from './compras.schema';
import {
	cambiarEstadoOrdenCompraTx,
	eliminarOrdenCompraTx,
	guardarOrdenCompraTx
} from './ordenes.server';
import { registrarRecepcionTx } from './recepcion.server';
const id = v.pipe(v.number(), v.integer(), v.minValue(1));

export const getOrdenesCompra = query(
	v.object({
		search: v.optional(v.string()),
		estados: v.optional(v.array(v.picklist(ESTADOS_ORDEN_COMPRA))),
		responsables: v.optional(v.array(id)),
		sinResponsable: v.optional(v.boolean()),
		entrega: v.optional(v.picklist(ENTREGAS_COMPRA)),
		monedas: v.optional(v.array(v.picklist(MONEDAS))),
		fecha: v.optional(v.string()),
		sort: v.optional(v.picklist(ORDEN_ORDENES_COMPRA)),
		direction,
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
	}),
	async (filtros) => {
		const user = await requirePermission('compras', 'view');
		const veImportes = await puedeVerImportes(user, 'compras');
		const resultado = await listarOrdenesCompra({
			...filtros,
			sort: !veImportes && filtros.sort === 'total' ? undefined : filtros.sort
		});
		if (veImportes) return resultado;
		return {
			...resultado,
			totales: resultado.totales.map((fila) => ({ ...fila, importe: 0 })),
			data: resultado.data.map((orden) => ({ ...orden, total: 0, recibido: 0 }))
		};
	}
);

export const getOrdenCompra = query(id, async (ordenId) => {
	const user = await requirePermission('compras', 'view');
	const orden = await obtenerOrdenCompra(ordenId);
	const [veImportes, veFinanzas] = await Promise.all([
		puedeVerImportes(user, 'compras'),
		tienePermiso(user, 'finanzas', 'view')
	]);
	return {
		...(veImportes ? orden : { ...orden, total: 0 }),
		lineas: veImportes ? orden.lineas : orden.lineas.map((l) => ocultar(l, ['precio_unitario'])),
		comprobantes: veFinanzas ? orden.comprobantes : [],
		veImportes
	};
});

export const getProveedoresCompra = query(
	v.object({ busqueda: v.optional(v.string(), ''), incluir: v.optional(v.number()) }),
	async ({ busqueda, incluir }) => {
		await requirePermission('compras', 'view');
		const termino = busqueda ? `%${busqueda}%` : null;
		return db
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
);

export const buscarInsumosCompra = query(
	v.object({ busqueda: v.optional(v.string(), ''), proveedor_id: v.optional(v.number()) }),
	async ({ busqueda, proveedor_id }) => {
		const user = await requirePermission('compras', 'view');
		const veImportes = await puedeVerImportes(user, 'compras');
		const termino = busqueda.trim() ? `%${busqueda.trim()}%` : null;
		const ultima = sql`(select l.*, o.moneda from ${orden_compra_lineas} l join ${ordenes_compra} o on o.id = l.orden_compra_id where l.insumo_id = ${insumos}.id and o.estado <> 'cancelada' ${proveedor_id ? sql`and o.proveedor_id = ${proveedor_id}` : sql``} order by o.fecha desc, l.id desc limit 1)`;
		const filas = await db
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
);

export const guardarOrdenCompra = command(OrdenSchema, async (data) => {
	const user = await requirePermission('compras', data.id ? 'edit' : 'create');
	const veImportes = await puedeVerImportes(user, 'compras');
	const dolar = veImportes || data.moneda === 'USD' ? null : await dolarBNA();

	const ordenId = await db.transaction((tx) =>
		guardarOrdenCompraTx(tx, data, { usuarioId: user.id, veImportes, dolarVenta: dolar?.venta })
	);

	if (data.id) await getOrdenCompra(ordenId).refresh();
	return { id: ordenId };
});

export const cambiarEstadoOrdenCompra = command(
	v.object({ id, accion: v.picklist(ACCIONES_ORDEN_COMPRA) }),
	async ({ id: ordenId, accion }) => {
		await requirePermission('compras', 'edit');
		await db.transaction((tx) => cambiarEstadoOrdenCompraTx(tx, ordenId, accion));
		await getOrdenCompra(ordenId).refresh();
	}
);

export const eliminarOrdenCompra = command(id, async (ordenId) => {
	await requirePermission('compras', 'delete');
	await db.transaction((tx) => eliminarOrdenCompraTx(tx, ordenId));
});

export const registrarRecepcion = command(RecepcionCompraSchema, async (data) => {
	const user = await requirePermission('compras', 'edit');
	if (data.actualizar_costos) await requireImportes('compras');
	await db.transaction((tx) => registrarRecepcionTx(tx, data, user.id));
	await getOrdenCompra(data.orden_id).refresh();
});

export const getOrdenesCompraProveedor = query(
	v.object({ proveedor_id: id, incluir: v.optional(v.number()) }),
	async ({ proveedor_id, incluir }) => {
		await requirePermission('finanzas', 'view');
		const filas = await db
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
);
