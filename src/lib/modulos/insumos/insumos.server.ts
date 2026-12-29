import { and, asc, count, desc, eq, ilike, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	categorias_insumos,
	contactos,
	controlaStockInsumo,
	insumo_proveedores,
	insumos,
	movimientos_insumos,
	nombreInsumo,
	proveedores,
	tipoInsumo,
	tipos_insumo,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import { ocultar } from '#lib/server/auth/permissions.ts';
import { saldoMovimientos } from '#lib/modulos/insumos/inventario.server.ts';
import { palabrasBusqueda } from '#lib/utils/busqueda.ts';
import { esProveedorHabitual } from './proveedores.server';

export type FiltrosInsumos = {
	search?: string;
	tipo?: string;
	categoriaId?: number;
	marca?: string;
	variante?: string;
	sort?: 'nombre' | 'codigo' | 'costo_unitario';
	direction?: 'asc' | 'desc';
	page?: number;
	limit?: number;
};

export const coincideInsumo = (busqueda: string) =>
	and(
		...palabrasBusqueda(busqueda).map((palabra) =>
			ilike(sql`concat_ws(' ', ${insumos.codigo}, ${nombreInsumo})`, `%${palabra}%`)
		)
	);

export async function marcasYVariantes() {
	const [marcas, variantes] = await Promise.all([
		db
			.selectDistinct({ valor: insumos.marca })
			.from(insumos)
			.where(and(eq(insumos.activo, true), isNotNull(insumos.marca)))
			.orderBy(asc(insumos.marca)),
		db
			.selectDistinct({ valor: insumos.variante })
			.from(insumos)
			.where(and(eq(insumos.activo, true), isNotNull(insumos.variante)))
			.orderBy(asc(insumos.variante))
	]);
	return {
		marcas: marcas.flatMap(({ valor }) => valor ?? []),
		variantes: variantes.flatMap(({ valor }) => valor ?? [])
	};
}

export async function marcaCanonica(
	marca: string | null | undefined,
	ejecutor: Tx | typeof db = db
) {
	if (!marca) return marca;
	const [existente] = await ejecutor
		.select({ marca: insumos.marca })
		.from(insumos)
		.where(eq(sql`lower(${insumos.marca})`, marca.toLowerCase()))
		.orderBy(asc(insumos.id))
		.limit(1);
	return existente?.marca ?? marca;
}

export const consultaInsumos = () =>
	db
		.select({
			insumo: insumos,
			nombre: nombreInsumo,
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
		.leftJoin(contactos, eq(proveedores.contacto_id, contactos.id));

export async function listarInsumos(
	{
		search,
		tipo,
		categoriaId,
		marca,
		variante,
		sort = 'nombre',
		direction = 'asc',
		page = 1,
		limit = 50
	}: FiltrosInsumos,
	conImportes: boolean
) {
	if (!conImportes && sort === 'costo_unitario') sort = 'nombre';
	const conditions: (SQL | undefined)[] = [eq(insumos.activo, true)];
	if (search) conditions.push(coincideInsumo(search));
	if (tipo) {
		const tipoId = Number(tipo);
		conditions.push(Number.isInteger(tipoId) ? eq(insumos.tipo_id, tipoId) : eq(tipoInsumo, tipo));
	}
	if (categoriaId) conditions.push(eq(insumos.categoria_id, categoriaId));
	if (marca) conditions.push(eq(insumos.marca, marca));
	if (variante) conditions.push(eq(insumos.variante, variante));
	const where = and(...conditions);
	const columnaOrden = {
		nombre: nombreInsumo,
		codigo: insumos.codigo,
		costo_unitario: insumos.costo_unitario
	}[sort];
	const orden = direction === 'desc' ? desc(columnaOrden) : asc(columnaOrden);
	const data = await consultaInsumos()
		.where(where)
		.orderBy(orden, asc(insumos.id))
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
		data: data.map(({ insumo, nombre, unidad, tipo, categoria, proveedor, controla_stock }) => ({
			...(conImportes ? insumo : ocultar(insumo, ['costo_unitario', 'flete_porcentaje'])),
			nombre,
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
				nombre: nombreInsumo,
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
