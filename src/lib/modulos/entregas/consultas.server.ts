import { error } from '@sveltejs/kit';
import {
	and,
	asc,
	count,
	desc,
	eq,
	ilike,
	inArray,
	isNotNull,
	sql,
	type AnyColumn,
	type SQL
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.ts';
import {
	contactos,
	controlaStockInsumo,
	depositos,
	empleados,
	insumo_presentaciones,
	insumos,
	lugares,
	movimientos_insumos,
	nombreInsumo,
	orden_entrega_lineas,
	ordenes_entrega,
	unidadInsumo,
	usuarios
} from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { condicionPeriodo, ordenSegun } from '#lib/server/listados.ts';
import { coincideInsumo } from '#lib/modulos/insumos/insumos.server.ts';
import { saldoMovimientos } from '#lib/modulos/insumos/saldo.server.ts';
import { palabrasBusqueda } from '#lib/utils/busqueda.ts';
import { lugarAccesible, type AccesoEntregas } from './acceso.server';
import type { FiltrosOrdenesEntrega } from './filtros-ordenes';
import { nombreUsuario } from './lugares.server';
import {
	ESTADOS_ENTREGA_ABIERTOS,
	admiteAccion,
	formatearOrdenEntrega,
	type OrdenOrdenesEntrega
} from './tipos';

const abierta = inArray(ordenes_entrega.estado, [...ESTADOS_ENTREGA_ABIERTOS]);

const COLUMNAS_ORDEN: Record<OrdenOrdenesEntrega, (AnyColumn | SQL)[]> = {
	numero: [ordenes_entrega.numero],
	fecha: [ordenes_entrega.fecha],
	lugar: [sql`lower(${lugares.nombre})`],
	cliente: [sql`lower(${contactos.razon_social})`],
	entrega: [ordenes_entrega.fecha_entrega],
	estado: [
		sql`array_position(array['por_preparar','preparada','en_vehiculo','entregada','anulada'], ${ordenes_entrega.estado})`
	]
};

function condiciones(filtros: Partial<FiltrosOrdenesEntrega>, acceso: AccesoEntregas) {
	return and(
		lugarAccesible(ordenes_entrega.lugar_id, acceso),
		...palabrasBusqueda(filtros.search ?? '').map((palabra) =>
			ilike(
				sql`concat_ws(' ', 'OE-' || lpad(${ordenes_entrega.numero}::text, 5, '0'), ${lugares.nombre}, ${contactos.razon_social}, ${ordenes_entrega.orden_compra_cliente}, ${ordenes_entrega.notas})`,
				`%${palabra}%`
			)
		),
		filtros.estados?.length ? inArray(ordenes_entrega.estado, filtros.estados) : undefined,
		filtros.depositos?.length ? inArray(ordenes_entrega.deposito_id, filtros.depositos) : undefined,
		filtros.supervisores?.length
			? inArray(ordenes_entrega.supervisor_id, filtros.supervisores)
			: undefined,
		filtros.notas ? isNotNull(ordenes_entrega.notas) : undefined,
		condicionPeriodo(ordenes_entrega.fecha, filtros.fecha)
	);
}

export async function listarOrdenesEntrega(
	filtros: Partial<FiltrosOrdenesEntrega> & { limit?: number },
	acceso: AccesoEntregas,
	ejecutor: Ejecutor = db
) {
	const { page = 1, limit = 50 } = filtros;
	const where = condiciones(filtros, acceso);
	const filas = await ejecutor
		.select({
			id: ordenes_entrega.id,
			numero: ordenes_entrega.numero,
			fecha: ordenes_entrega.fecha,
			fecha_entrega: ordenes_entrega.fecha_entrega,
			estado: ordenes_entrega.estado,
			notas: ordenes_entrega.notas,
			orden_compra_cliente: ordenes_entrega.orden_compra_cliente,
			lugar: lugares.nombre,
			cliente: contactos.razon_social,
			deposito: depositos.nombre,
			supervisor: sql<
				string | null
			>`case when ${usuarios.id} is not null then ${nombreUsuario} end`,
			lineas:
				sql<number>`(select count(*) from ${orden_entrega_lineas} l where l.orden_entrega_id = ${ordenes_entrega.id})`.mapWith(
					Number
				)
		})
		.from(ordenes_entrega)
		.innerJoin(lugares, eq(lugares.id, ordenes_entrega.lugar_id))
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.innerJoin(depositos, eq(depositos.id, ordenes_entrega.deposito_id))
		.leftJoin(usuarios, eq(usuarios.id, ordenes_entrega.supervisor_id))
		.leftJoin(empleados, eq(empleados.id, usuarios.empleado_id))
		.where(where)
		.orderBy(
			...(ordenSegun(COLUMNAS_ORDEN, filtros.sort, filtros.direction ?? 'asc') ?? [
				sql`${abierta} desc`
			]),
			desc(ordenes_entrega.numero)
		)
		.limit(limit)
		.offset((page - 1) * limit);
	const [{ total }] = await ejecutor
		.select({ total: count() })
		.from(ordenes_entrega)
		.innerJoin(lugares, eq(lugares.id, ordenes_entrega.lugar_id))
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.where(where);
	return {
		data: filas.map((fila) => ({ ...fila, codigo: formatearOrdenEntrega(fila.numero) })),
		total,
		totalPages: Math.ceil(total / limit),
		currentPage: page
	};
}

async function stockEnDeposito(ejecutor: Ejecutor, depositoId: number, insumoIds: number[]) {
	if (!insumoIds.length) return new Map<number, number>();
	const filas = await ejecutor
		.select({ insumo_id: movimientos_insumos.insumo_id, stock: saldoMovimientos })
		.from(movimientos_insumos)
		.where(
			and(
				eq(movimientos_insumos.deposito_id, depositoId),
				inArray(movimientos_insumos.insumo_id, insumoIds)
			)
		)
		.groupBy(movimientos_insumos.insumo_id);
	return new Map(filas.map((fila) => [fila.insumo_id, fila.stock]));
}

export async function obtenerOrdenEntrega(
	id: number,
	acceso: AccesoEntregas,
	ejecutor: Ejecutor = db
) {
	const [fila] = await ejecutor
		.select({
			orden: ordenes_entrega,
			lugar: {
				nombre: lugares.nombre,
				direccion: lugares.direccion,
				localidad: lugares.localidad,
				provincia: lugares.provincia,
				latitud: lugares.latitud,
				longitud: lugares.longitud,
				observaciones: lugares.observaciones
			},
			cliente: { razon_social: contactos.razon_social, cuit: contactos.cuit },
			deposito: depositos.nombre,
			supervisor: sql<
				string | null
			>`case when ${usuarios.id} is not null then ${nombreUsuario} end`,
			entrego: sql<string | null>`(
				select coalesce(nullif(concat_ws(' ', e.nombre, e.apellido), ''), u.username)
				from ${usuarios} u left join ${empleados} e on e.id = u.empleado_id
				where u.id = ${ordenes_entrega.entregada_por}
			)`
		})
		.from(ordenes_entrega)
		.innerJoin(lugares, eq(lugares.id, ordenes_entrega.lugar_id))
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.innerJoin(depositos, eq(depositos.id, ordenes_entrega.deposito_id))
		.leftJoin(usuarios, eq(usuarios.id, ordenes_entrega.supervisor_id))
		.leftJoin(empleados, eq(empleados.id, usuarios.empleado_id))
		.where(and(eq(ordenes_entrega.id, id), lugarAccesible(ordenes_entrega.lugar_id, acceso)));
	if (!fila) error(404, 'Orden de entrega no encontrada');

	const pedido = alias(insumos, 'pedido');
	const lineas = await ejecutor
		.select({
			id: orden_entrega_lineas.id,
			insumo_id: orden_entrega_lineas.insumo_id,
			codigo: insumos.codigo,
			nombre: nombreInsumo,
			grupo_id: insumos.grupo_reposicion_id,
			controla_stock: controlaStockInsumo,
			pedido: sql<
				string | null
			>`case when ${pedido.id} is not null then concat_ws(' · ', ${pedido.nombre}, ${pedido.marca}, ${pedido.variante}) end`,
			unidad_base: unidadInsumo,
			presentacion_id: orden_entrega_lineas.presentacion_id,
			factor: orden_entrega_lineas.factor,
			unidad: orden_entrega_lineas.unidad,
			cantidad: orden_entrega_lineas.cantidad,
			cantidad_preparada: orden_entrega_lineas.cantidad_preparada,
			cantidad_entregada: orden_entrega_lineas.cantidad_entregada
		})
		.from(orden_entrega_lineas)
		.innerJoin(insumos, eq(insumos.id, orden_entrega_lineas.insumo_id))
		.leftJoin(pedido, eq(pedido.id, orden_entrega_lineas.insumo_pedido_id))
		.where(eq(orden_entrega_lineas.orden_entrega_id, id))
		.orderBy(asc(orden_entrega_lineas.posicion));

	const preparable = admiteAccion(fila.orden.estado, 'preparar');
	const grupos = preparable ? lineas.flatMap((linea) => linea.grupo_id ?? []) : [];
	const alternativas = grupos.length
		? await ejecutor
				.select({ id: insumos.id, nombre: nombreInsumo, grupo_id: insumos.grupo_reposicion_id })
				.from(insumos)
				.where(and(inArray(insumos.grupo_reposicion_id, grupos), eq(insumos.activo, true)))
				.orderBy(asc(nombreInsumo))
		: [];
	const stock =
		admiteAccion(fila.orden.estado, 'reabrir') || preparable
			? await stockEnDeposito(ejecutor, fila.orden.deposito_id, [
					...lineas.map((linea) => linea.insumo_id),
					...alternativas.map((insumo) => insumo.id)
				])
			: null;
	return {
		...fila.orden,
		codigo: formatearOrdenEntrega(fila.orden.numero),
		lugar: fila.lugar,
		cliente: fila.cliente,
		deposito: fila.deposito,
		supervisor: fila.supervisor,
		entrego: fila.entrego,
		lineas: lineas.map(({ grupo_id, ...linea }) => ({
			...linea,
			stock: stock && linea.controla_stock ? (stock.get(linea.insumo_id) ?? 0) : null,
			alternativas: alternativas
				.filter((insumo) => insumo.grupo_id === grupo_id && insumo.id !== linea.insumo_id)
				.map(({ id, nombre }) => ({ id, nombre, stock: stock?.get(id) ?? 0 }))
		}))
	};
}

export type OrdenEntregaCompleta = Awaited<ReturnType<typeof obtenerOrdenEntrega>>;

export async function insumosEntrega(busqueda: string, ejecutor: Ejecutor = db) {
	const filas = await ejecutor
		.select({
			id: insumos.id,
			codigo: insumos.codigo,
			nombre: nombreInsumo,
			unidad: unidadInsumo
		})
		.from(insumos)
		.where(and(eq(insumos.activo, true), coincideInsumo(busqueda)))
		.orderBy(asc(nombreInsumo))
		.limit(30);
	if (!filas.length) return [];
	const presentaciones = await presentacionesEntrega(
		filas.map((fila) => fila.id),
		ejecutor
	);
	return filas.map((fila) => ({
		...fila,
		presentaciones: presentaciones.filter((p) => p.insumo_id === fila.id && p.activo)
	}));
}

export const presentacionesEntrega = (insumoIds: number[], ejecutor: Ejecutor = db) =>
	ejecutor
		.select({
			id: insumo_presentaciones.id,
			insumo_id: insumo_presentaciones.insumo_id,
			nombre: insumo_presentaciones.nombre,
			factor: insumo_presentaciones.factor,
			activo: insumo_presentaciones.activo
		})
		.from(insumo_presentaciones)
		.where(inArray(insumo_presentaciones.insumo_id, insumoIds))
		.orderBy(asc(insumo_presentaciones.factor), asc(insumo_presentaciones.nombre));
