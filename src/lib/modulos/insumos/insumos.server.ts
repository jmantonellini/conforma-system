import { and, asc, count, desc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	categorias_insumos,
	contactos,
	controlaStockInsumo,
	insumo_proveedores,
	insumos,
	movimientos_insumos,
	proveedores,
	tipoInsumo,
	tipos_insumo,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import { ocultar } from '#lib/server/auth/permissions.ts';
import { saldoMovimientos } from '#lib/modulos/insumos/inventario.server.ts';
import { esProveedorHabitual } from './proveedores.server';

export type FiltrosInsumos = {
	search?: string;
	tipo?: string;
	categoriaId?: number;
	sort?: 'nombre' | 'codigo' | 'costo_unitario';
	direction?: 'asc' | 'desc';
	page?: number;
	limit?: number;
};

export async function listarInsumos(
	{
		search,
		tipo,
		categoriaId,
		sort = 'nombre',
		direction = 'asc',
		page = 1,
		limit = 50
	}: FiltrosInsumos,
	conImportes: boolean
) {
	if (!conImportes && sort === 'costo_unitario') sort = 'nombre';
	const conditions: (SQL | undefined)[] = [eq(insumos.activo, true)];
	if (search) {
		const term = `%${search}%`;
		conditions.push(or(ilike(insumos.codigo, term), ilike(insumos.nombre, term)));
	}
	if (tipo) {
		const tipoId = Number(tipo);
		conditions.push(Number.isInteger(tipoId) ? eq(insumos.tipo_id, tipoId) : eq(tipoInsumo, tipo));
	}
	if (categoriaId) conditions.push(eq(insumos.categoria_id, categoriaId));
	const where = and(...conditions);
	const columnaOrden = {
		nombre: insumos.nombre,
		codigo: insumos.codigo,
		costo_unitario: insumos.costo_unitario
	}[sort];
	const orden = direction === 'desc' ? desc(columnaOrden) : asc(columnaOrden);
	const data = await db
		.select({
			insumo: insumos,
			unidad: unidadInsumo,
			tipo: {
				id: tipos_insumo.id,
				nombre: tipos_insumo.nombre
			},
			controla_stock: controlaStockInsumo,
			categoria: {
				id: categorias_insumos.id,
				nombre: categorias_insumos.nombre
			},
			proveedor: {
				id: proveedores.id,
				nombre: contactos.razon_social
			}
		})
		.from(insumos)
		.leftJoin(tipos_insumo, eq(insumos.tipo_id, tipos_insumo.id))
		.leftJoin(categorias_insumos, eq(insumos.categoria_id, categorias_insumos.id))
		.leftJoin(insumo_proveedores, esProveedorHabitual)
		.leftJoin(proveedores, eq(insumo_proveedores.proveedor_id, proveedores.id))
		.leftJoin(contactos, eq(proveedores.contacto_id, contactos.id))
		.where(where)
		.orderBy(orden)
		.limit(limit)
		.offset((page - 1) * limit);
	const [total] = await db.select({ count: count() }).from(insumos).where(where);
	const insumoIds = data.map((item) => item.insumo.id);
	const saldos = insumoIds.length
		? await db
				.select({
					insumo_id: movimientos_insumos.insumo_id,
					saldo: saldoMovimientos
				})
				.from(movimientos_insumos)
				.where(inArray(movimientos_insumos.insumo_id, insumoIds))
				.groupBy(movimientos_insumos.insumo_id)
		: [];
	const saldosPorInsumo = new Map(saldos.map((item) => [item.insumo_id, Number(item.saldo)]));
	return {
		data: data.map(({ insumo, unidad, tipo, categoria, proveedor, controla_stock }) => ({
			...(conImportes ? insumo : ocultar(insumo, ['costo_unitario', 'flete_porcentaje'])),
			unidad,
			tipo,
			categoria,
			proveedor,
			controla_stock,
			stock: saldosPorInsumo.get(insumo.id) ?? 0
		})),
		total: total?.count ?? 0,
		totalPages: Math.ceil((total?.count ?? 0) / limit),
		currentPage: page
	};
}

export async function opcionesInsumos(conImportes: boolean) {
	const [filas, saldos] = await Promise.all([
		db
			.select({
				id: insumos.id,
				codigo: insumos.codigo,
				nombre: insumos.nombre,
				costo_unitario: insumos.costo_unitario,
				unidad: unidadInsumo,
				controla_stock: controlaStockInsumo
			})
			.from(insumos)
			.where(eq(insumos.activo, true))
			.orderBy(asc(insumos.codigo)),
		db
			.select({ insumo_id: movimientos_insumos.insumo_id, saldo: saldoMovimientos })
			.from(movimientos_insumos)
			.groupBy(movimientos_insumos.insumo_id)
	]);
	const saldoPorInsumo = new Map(saldos.map((fila) => [fila.insumo_id, fila.saldo]));
	return filas.map((fila) => ({
		...fila,
		costo_unitario: conImportes ? fila.costo_unitario : null,
		stock: saldoPorInsumo.get(fila.id) ?? 0
	}));
}
