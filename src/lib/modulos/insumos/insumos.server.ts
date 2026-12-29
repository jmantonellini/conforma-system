import { error } from '@sveltejs/kit';
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import {
	categorias_insumos,
	contactos,
	controlaStockInsumo,
	depositos,
	empleados,
	insumo_presentaciones,
	insumo_proveedores,
	insumos,
	movimientos_insumos,
	nombreInsumo,
	producto_insumos,
	productos,
	proveedores,
	tipoInsumo,
	tipos_insumo,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import { ocultar } from '#lib/server/auth/permissions.ts';
import { saldoMovimientos } from '#lib/modulos/insumos/inventario.server.ts';
import { palabrasBusqueda } from '#lib/utils/busqueda.ts';
import { resolverCatalogosElegidos } from './catalogos.server';
import { asignarProveedorHabitualTx, esProveedorHabitual } from './proveedores.server';
import type * as v from 'valibot';
import type { InsumoSchema, InsumoSchemaUpdate } from './insumos.schema';
import { costoConFlete } from './presentaciones';
import { verificarUnidadDeGrupo } from './reposicion.server';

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

export async function saldosPorInsumo(ejecutor: Ejecutor, ids?: number[]) {
	if (ids && !ids.length) return new Map<number, number>();
	const saldos = await ejecutor
		.select({ insumo_id: movimientos_insumos.insumo_id, saldo: saldoMovimientos })
		.from(movimientos_insumos)
		.where(ids ? inArray(movimientos_insumos.insumo_id, ids) : undefined)
		.groupBy(movimientos_insumos.insumo_id);
	return new Map(saldos.map((fila) => [fila.insumo_id, fila.saldo]));
}

export const consultaInsumos = (ejecutor: Ejecutor = db) =>
	ejecutor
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
	const saldos = await saldosPorInsumo(
		db,
		data.map((item) => item.insumo.id)
	);
	return {
		data: data.map(({ insumo, nombre, unidad, tipo, categoria, proveedor, controla_stock }) => ({
			...(conImportes ? insumo : ocultar(insumo, ['costo_unitario', 'flete_porcentaje'])),
			nombre,
			unidad,
			tipo,
			categoria,
			proveedor,
			controla_stock,
			stock: saldos.get(insumo.id) ?? 0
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
		saldosPorInsumo(db)
	]);
	return filas.map((fila) => ({
		...fila,
		costo_unitario: conImportes ? fila.costo_unitario : null,
		stock: saldos.get(fila.id) ?? 0
	}));
}

export function movimientosInsumos(
	ejecutor: Ejecutor,
	{ orden_id, insumo_id, limit = 50 }: { orden_id?: number; insumo_id?: number; limit?: number }
) {
	return ejecutor
		.select({
			id: movimientos_insumos.id,
			tipo: movimientos_insumos.tipo,
			fuente: movimientos_insumos.fuente,
			lote_id: movimientos_insumos.lote_id,
			cantidad: movimientos_insumos.cantidad,
			motivo: movimientos_insumos.motivo,
			created_at: movimientos_insumos.created_at,
			deposito: depositos.nombre,
			insumo: {
				id: insumos.id,
				codigo: insumos.codigo,
				nombre: nombreInsumo,
				unidad: unidadInsumo
			},
			empleado: { id: empleados.id, nombre: empleados.nombre, apellido: empleados.apellido },
			orden_fabricacion_id: movimientos_insumos.orden_fabricacion_id
		})
		.from(movimientos_insumos)
		.innerJoin(insumos, eq(movimientos_insumos.insumo_id, insumos.id))
		.innerJoin(empleados, eq(movimientos_insumos.empleado_id, empleados.id))
		.innerJoin(depositos, eq(movimientos_insumos.deposito_id, depositos.id))
		.where(
			and(
				orden_id ? eq(movimientos_insumos.orden_fabricacion_id, orden_id) : undefined,
				insumo_id ? eq(movimientos_insumos.insumo_id, insumo_id) : undefined
			)
		)
		.orderBy(desc(movimientos_insumos.created_at), desc(movimientos_insumos.id))
		.limit(limit);
}

export async function insumoPorId(ejecutor: Ejecutor, id: number, conImportes: boolean) {
	const [resultado] = await consultaInsumos(ejecutor).where(eq(insumos.id, id)).limit(1);
	if (!resultado) error(404, 'Insumo no encontrado');

	const [saldos, usos] = await Promise.all([
		saldosPorInsumo(ejecutor, [id]),
		ejecutor
			.select({
				id: productos.id,
				codigo: productos.codigo,
				nombre: productos.nombre,
				cantidad: producto_insumos.cantidad
			})
			.from(producto_insumos)
			.innerJoin(productos, eq(productos.id, producto_insumos.producto_id))
			.where(eq(producto_insumos.insumo_id, id))
			.orderBy(productos.nombre)
	]);

	const { insumo, nombre, ...resto } = resultado;
	return {
		...(conImportes ? insumo : ocultar(insumo, ['costo_unitario', 'flete_porcentaje'])),
		nombre_completo: nombre,
		...resto,
		stock: saldos.get(id) ?? 0,
		usos
	};
}

async function exigirReferenciasInsumo(
	tx: Tx,
	data: { proveedor_id?: number | null; categoria_id?: number | null }
) {
	await exigirExistentes(tx, proveedores, data.proveedor_id || null, 'Proveedor no encontrado');
	await exigirExistentes(
		tx,
		categorias_insumos,
		data.categoria_id || null,
		'Categoría no encontrada'
	);
}

function valoresInsumo(
	data: v.InferOutput<typeof InsumoSchema> | v.InferOutput<typeof InsumoSchemaUpdate>
) {
	return {
		codigo: data.codigo,
		nombre: data.nombre,
		marca: data.marca,
		variante: data.variante,
		observaciones: data.observaciones,
		categoria_id: data.categoria_id || undefined
	};
}

export async function crearInsumoTx(
	tx: Tx,
	data: v.InferOutput<typeof InsumoSchema>,
	conImportes: boolean
) {
	await exigirReferenciasInsumo(tx, data);
	const catalogo = await resolverCatalogosElegidos(tx, data.tipo, data.unidad);
	const [creado] = await tx
		.insert(insumos)
		.values({
			...valoresInsumo(data),
			flete_porcentaje: conImportes ? data.flete_porcentaje : 0,
			costo_unitario: conImportes ? costoConFlete(data.costo_unitario, data.flete_porcentaje) : 0,
			...catalogo,
			created_at: new Date(),
			updated_at: new Date()
		})
		.returning();
	if (data.proveedor_id) await asignarProveedorHabitualTx(tx, creado.id, data.proveedor_id);
	if (data.copiar_de) {
		const presentaciones = await tx
			.select({ nombre: insumo_presentaciones.nombre, factor: insumo_presentaciones.factor })
			.from(insumo_presentaciones)
			.where(
				and(
					eq(insumo_presentaciones.insumo_id, data.copiar_de),
					eq(insumo_presentaciones.activo, true)
				)
			);
		if (presentaciones.length) {
			await tx
				.insert(insumo_presentaciones)
				.values(presentaciones.map((p) => ({ ...p, insumo_id: creado.id })));
		}
	}
	return creado;
}

export async function actualizarInsumoTx(
	tx: Tx,
	data: v.InferOutput<typeof InsumoSchemaUpdate>,
	conImportes: boolean
) {
	const id = Number(data.id);
	await exigirReferenciasInsumo(tx, data);
	const catalogo = await resolverCatalogosElegidos(tx, data.tipo, data.unidad);
	await verificarUnidadDeGrupo({ id }, catalogo.unidad_id, tx);
	const [insumo] = await tx
		.update(insumos)
		.set({
			...valoresInsumo(data),
			...(conImportes
				? {
						flete_porcentaje: data.flete_porcentaje,
						costo_unitario: costoConFlete(data.costo_unitario, data.flete_porcentaje)
					}
				: {}),
			...catalogo,
			updated_at: new Date()
		})
		.where(eq(insumos.id, id))
		.returning();
	return insumo;
}

export async function desactivarInsumo(ejecutor: Ejecutor, id: number) {
	await ejecutor
		.update(insumos)
		.set({ activo: false, updated_at: new Date() })
		.where(eq(insumos.id, id));
}
