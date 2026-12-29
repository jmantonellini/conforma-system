import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { command, form, query, requested } from '$app/server';
import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import {
	categorias_insumos,
	contactos,
	depositos,
	empleados,
	insumo_presentaciones,
	insumo_proveedores,
	insumos,
	lotes_consumo,
	movimientos_insumos,
	ordenes_fabricacion,
	producto_insumos,
	productos,
	proveedores,
	tipos_insumo,
	unidades_medida,
	nombreInsumo,
	unidadInsumo,
	controlaStockInsumo
} from '#lib/server/db/schema/index.ts';
import { costoConFlete, enUnidadBase, textoPresentacion } from './presentaciones';
import { ImportarInsumosSchema, InsumoSchema, InsumoSchemaUpdate } from './insumos.schema';
import { listarInsumos, marcaCanonica, marcasYVariantes, opcionesInsumos } from './insumos.server';
import {
	ocultar,
	requireImportes,
	requirePermission,
	tienePermiso,
	veImportesSesion
} from '#lib/server/auth/permissions.ts';
import {
	consumidoPorInsumoOrdenTx,
	obtenerInsumosRequeridosOrdenTx,
	saldoMovimientos,
	registrarMovimientoInsumoTx,
	verificarEmpleadoActivo
} from '#lib/modulos/insumos/inventario.server.ts';
import { verificarUnidadDeGrupo } from './reposicion.server';
import { asignarProveedorHabitualTx, esProveedorHabitual } from './proveedores.server';

function normalizarCodigoCatalogo(valor: string, prefijo: string) {
	const base = valor
		.trim()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-zA-Z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.toLowerCase();
	return (base || `${prefijo}_${Date.now().toString(36)}`).slice(0, 50);
}

async function crearTipoInsumoSiFalta(nombre: string) {
	const valor = nombre?.trim();
	if (!valor) return undefined;
	const codigo = normalizarCodigoCatalogo(valor, 'tipo');
	const [existente] = await db
		.select()
		.from(tipos_insumo)
		.where(or(eq(tipos_insumo.codigo, codigo), ilike(tipos_insumo.nombre, valor)))
		.limit(1);
	if (existente) return existente;
	const [tipo] = await db
		.insert(tipos_insumo)
		.values({ codigo, nombre: valor, activo: true })
		.returning();
	return tipo;
}

async function crearUnidadMedidaSiFalta(nombre: string) {
	const valor = nombre?.trim();
	if (!valor) return undefined;
	const codigo = normalizarCodigoCatalogo(valor, 'unidad');
	const [existente] = await db
		.select()
		.from(unidades_medida)
		.where(or(eq(unidades_medida.codigo, codigo), ilike(unidades_medida.nombre, valor)))
		.limit(1);
	if (existente) return existente;
	const [unidad] = await db
		.insert(unidades_medida)
		.values({ codigo, nombre: valor, dimension: 'general', activo: true })
		.returning();
	return unidad;
}

async function crearCategoriaInsumoSiFalta(nombre: string) {
	const valor = nombre?.trim();
	if (!valor) return undefined;
	const [existente] = await db
		.select()
		.from(categorias_insumos)
		.where(ilike(categorias_insumos.nombre, valor))
		.limit(1);
	if (existente) return existente;
	const [categoria] = await db
		.insert(categorias_insumos)
		.values({
			nombre: valor,
			descripcion: 'Creada automáticamente durante importación',
			activo: true
		})
		.returning();
	return categoria;
}

async function crearProveedorSiFalta(nombre: string) {
	const valor = nombre?.trim();
	if (!valor) return undefined;
	const codigo = normalizarCodigoCatalogo(valor, 'prov');
	const [empresaExistente] = await db
		.select()
		.from(contactos)
		.where(ilike(contactos.razon_social, valor))
		.limit(1);

	const contacto_id =
		empresaExistente?.id ??
		(
			await db
				.insert(contactos)
				.values({ razon_social: valor, pais: 'Argentina', activo: true, es_cliente: false })
				.returning()
		).at(0)?.id;

	if (!contacto_id) return undefined;

	const [proveedorExistente] = await db
		.select()
		.from(proveedores)
		.where(or(eq(proveedores.codigo, codigo), eq(proveedores.contacto_id, contacto_id)))
		.limit(1);
	if (proveedorExistente) return proveedorExistente;
	const [proveedor] = await db
		.insert(proveedores)
		.values({ contacto_id, codigo, activo: true })
		.returning();
	return proveedor;
}

async function resolverCatalogos(tipo: string, unidad: string) {
	const tipoId = Number(tipo);
	const unidadId = Number(unidad);
	const [tipoCatalogo, unidadCatalogo] = await Promise.all([
		db
			.select({ id: tipos_insumo.id, codigo: tipos_insumo.codigo, nombre: tipos_insumo.nombre })
			.from(tipos_insumo)
			.where(
				tipoId > 0
					? eq(tipos_insumo.id, tipoId)
					: or(eq(tipos_insumo.codigo, tipo), ilike(tipos_insumo.nombre, tipo))
			)
			.limit(1),
		db
			.select({
				id: unidades_medida.id,
				codigo: unidades_medida.codigo,
				nombre: unidades_medida.nombre
			})
			.from(unidades_medida)
			.where(
				unidadId > 0
					? eq(unidades_medida.id, unidadId)
					: or(eq(unidades_medida.codigo, unidad), ilike(unidades_medida.nombre, unidad))
			)
			.limit(1)
	]);

	const tipoResolvido = tipoCatalogo[0] ?? (await crearTipoInsumoSiFalta(tipo));
	const unidadResolvida = unidadCatalogo[0] ?? (await crearUnidadMedidaSiFalta(unidad));

	return { tipo_id: tipoResolvido?.id, unidad_id: unidadResolvida?.id };
}

async function resolverImportacion(fila: {
	tipo: string;
	unidad: string;
	categoria?: string;
	proveedor?: string;
}) {
	const catalogo = await resolverCatalogos(fila.tipo, fila.unidad);
	const [categoria, proveedor] = await Promise.all([
		fila.categoria
			? db
					.select({ id: categorias_insumos.id })
					.from(categorias_insumos)
					.where(
						or(
							ilike(categorias_insumos.nombre, fila.categoria),
							eq(categorias_insumos.id, Number(fila.categoria) || -1)
						)
					)
					.limit(1)
			: [],
		fila.proveedor
			? db
					.select({ id: proveedores.id })
					.from(proveedores)
					.innerJoin(contactos, eq(proveedores.contacto_id, contactos.id))
					.where(
						or(
							eq(proveedores.codigo, fila.proveedor),
							ilike(contactos.razon_social, fila.proveedor),
							eq(proveedores.id, Number(fila.proveedor) || -1)
						)
					)
					.limit(1)
			: []
	]);

	const categoriaFinal =
		categoria[0] ??
		(fila.categoria ? await crearCategoriaInsumoSiFalta(fila.categoria) : undefined);
	const proveedorFinal =
		proveedor[0] ?? (fila.proveedor ? await crearProveedorSiFalta(fila.proveedor) : undefined);

	return {
		...catalogo,
		categoria_id: categoriaFinal?.id,
		proveedor_id: proveedorFinal?.id
	};
}

type DatosInsumo = {
	codigo: string;
	nombre: string;
	marca?: string | null;
	variante?: string | null;
	flete_porcentaje?: number;
	observaciones?: string;
	categoria_id?: number;
};

function normalizarOpcionales(data: DatosInsumo) {
	return {
		codigo: data.codigo,
		nombre: data.nombre,
		marca: data.marca,
		variante: data.variante,
		flete_porcentaje: data.flete_porcentaje ?? 0,
		observaciones: data.observaciones,
		categoria_id: data.categoria_id || undefined
	};
}

export const getInsumos = query(
	v.optional(
		v.object({
			search: v.optional(v.string()),
			tipo: v.optional(v.string()),
			categoriaId: v.optional(v.number()),
			marca: v.optional(v.string()),
			variante: v.optional(v.string()),
			sort: v.optional(v.picklist(['nombre', 'codigo', 'costo_unitario']), 'nombre'),
			direction: v.optional(v.picklist(['asc', 'desc']), 'asc'),
			page: v.optional(v.pipe(v.number(), v.toMinValue(1)), 1),
			limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
		}),
		{}
	),
	async (filtros) => listarInsumos(filtros, await veImportesSesion('insumos'))
);

export const getInsumosOpciones = query(async () =>
	opcionesInsumos(await veImportesSesion('insumos'))
);

export const getMovimientosInsumos = query(
	v.object({
		orden_id: v.optional(v.number()),
		insumo_id: v.optional(v.number()),
		limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
	}),
	async ({ orden_id, insumo_id, limit = 50 }) => {
		await requirePermission('insumos', 'view');
		return db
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
);

export const registrarMovimientoInsumo = command(
	v.object({
		insumo_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		tipo: v.picklist(['ingreso', 'consumo']),
		cantidad: v.pipe(v.number(), v.minValue(0.000001)),
		empleado_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		orden_fabricacion_id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
		motivo: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Indicá para qué se usó el insumo'),
			v.maxLength(500)
		)
	}),
	async (data) => {
		const user = await requirePermission('insumos', 'edit');
		if (data.orden_fabricacion_id) await requirePermission('fabricacion', 'view');
		await db.transaction(async (tx) => {
			if (!(await verificarEmpleadoActivo(tx, data.empleado_id))) {
				error(400, 'Seleccioná un empleado activo');
			}
			if (data.orden_fabricacion_id) {
				const [orden] = await tx
					.select({ id: ordenes_fabricacion.id })
					.from(ordenes_fabricacion)
					.where(eq(ordenes_fabricacion.id, data.orden_fabricacion_id))
					.limit(1);
				if (!orden) error(404, 'Orden de fabricación no encontrada');
			}
			await registrarMovimientoInsumoTx(tx, { ...data, usuario_id: user.id });
		});
		requested(getInsumos, 1).refreshAll();
		if (await tienePermiso(user, 'insumos', 'view')) {
			getMovimientosInsumos({ limit: 50 }).refresh();
		}
		return { success: true };
	}
);

export const getPendientesReceta = query(
	v.pipe(v.number(), v.integer(), v.minValue(1)),
	async (ordenId) => {
		await requirePermission('insumos', 'view');
		await requirePermission('fabricacion', 'view');
		const { requeridos, consumidos } = await db.transaction(async (tx) => ({
			requeridos: await obtenerInsumosRequeridosOrdenTx(tx, ordenId).catch(() => []),
			consumidos: await consumidoPorInsumoOrdenTx(tx, ordenId)
		}));
		if (!requeridos.length) return [];
		const ids = requeridos.map((item) => item.insumo_id);
		const [detalles, saldos] = await Promise.all([
			db
				.select({
					id: insumos.id,
					codigo: insumos.codigo,
					nombre: nombreInsumo,
					unidad: unidadInsumo,
					controla_stock: controlaStockInsumo
				})
				.from(insumos)
				.where(inArray(insumos.id, ids)),
			db
				.select({ insumo_id: movimientos_insumos.insumo_id, saldo: saldoMovimientos })
				.from(movimientos_insumos)
				.where(inArray(movimientos_insumos.insumo_id, ids))
				.groupBy(movimientos_insumos.insumo_id)
		]);
		const detallePorId = new Map(detalles.map((detalle) => [detalle.id, detalle]));
		const saldoPorId = new Map(saldos.map((fila) => [fila.insumo_id, fila.saldo]));
		return requeridos.map((item) => {
			const consumido = consumidos.get(item.insumo_id) ?? 0;
			const detalle = detallePorId.get(item.insumo_id);
			return {
				insumo_id: item.insumo_id,
				codigo: detalle?.codigo ?? '',
				nombre: detalle?.nombre ?? 'Insumo',
				unidad: detalle?.unidad ?? '',
				requerido: item.cantidad,
				consumido,
				pendiente: Math.max(Number((item.cantidad - consumido).toFixed(4)), 0),
				controla_stock: detalle?.controla_stock ?? true,
				stock: saldoPorId.get(item.insumo_id) ?? 0
			};
		});
	}
);

export const registrarLoteConsumo = command(
	v.object({
		empleado_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		orden_fabricacion_id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
		motivo: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500))),
		items: v.pipe(
			v.array(
				v.object({
					insumo_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
					cantidad: v.pipe(v.number(), v.minValue(0.000001, 'Las cantidades deben ser mayores a 0'))
				})
			),
			v.minLength(1, 'Agregá al menos un insumo')
		)
	}),
	async ({ empleado_id, orden_fabricacion_id, motivo, items }) => {
		const user = await requirePermission('insumos', 'edit');
		if (orden_fabricacion_id) await requirePermission('fabricacion', 'view');
		const motivoFinal =
			motivo || (orden_fabricacion_id ? `Preparación de OF-${orden_fabricacion_id}` : '');
		if (!motivoFinal) error(400, 'Indicá para qué se usan los insumos');

		const agrupados = new Map<number, number>();
		for (const item of items) {
			agrupados.set(item.insumo_id, (agrupados.get(item.insumo_id) ?? 0) + item.cantidad);
		}

		const loteId = await db.transaction(async (tx) => {
			if (!(await verificarEmpleadoActivo(tx, empleado_id))) {
				error(400, 'Seleccioná un empleado activo');
			}
			if (orden_fabricacion_id) {
				const [orden] = await tx
					.select({ id: ordenes_fabricacion.id })
					.from(ordenes_fabricacion)
					.where(eq(ordenes_fabricacion.id, orden_fabricacion_id))
					.limit(1);
				if (!orden) error(404, 'Orden de fabricación no encontrada');
			}
			const [lote] = await tx
				.insert(lotes_consumo)
				.values({
					empleado_id,
					orden_fabricacion_id: orden_fabricacion_id ?? null,
					usuario_id: user.id,
					motivo: motivoFinal
				})
				.returning({ id: lotes_consumo.id });
			for (const [insumo_id, cantidad] of agrupados) {
				await registrarMovimientoInsumoTx(tx, {
					insumo_id,
					tipo: 'consumo',
					cantidad,
					orden_fabricacion_id,
					empleado_id,
					usuario_id: user.id,
					lote_id: lote.id,
					motivo: motivoFinal
				});
			}
			return lote.id;
		});

		requested(getInsumos, 1).refreshAll();
		getInsumosOpciones().refresh();
		getMovimientosInsumos({ limit: 100 }).refresh();
		if (orden_fabricacion_id) {
			getMovimientosInsumos({ orden_id: orden_fabricacion_id, limit: 100 }).refresh();
			getPendientesReceta(orden_fabricacion_id).refresh();
		}
		return { success: true, loteId, cantidad: agrupados.size };
	}
);

export const registrarLoteIngreso = command(
	v.object({
		empleado_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		deposito_id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
		motivo: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Indicá de dónde viene la mercadería'),
			v.maxLength(500)
		),
		items: v.pipe(
			v.array(
				v.object({
					insumo_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
					presentacion_id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
					cantidad: v.pipe(v.number(), v.minValue(0.000001, 'Las cantidades deben ser mayores a 0'))
				})
			),
			v.minLength(1, 'Agregá al menos un insumo')
		)
	}),
	async ({ empleado_id, deposito_id, motivo, items }) => {
		const user = await requirePermission('insumos', 'edit');
		const presentacionIds = items.flatMap((item) => item.presentacion_id ?? []);
		const presentaciones = presentacionIds.length
			? await db
					.select()
					.from(insumo_presentaciones)
					.where(inArray(insumo_presentaciones.id, presentacionIds))
			: [];
		const agrupados = new Map<number, { cantidad: number; detalle: string[] }>();
		for (const item of items) {
			const presentacion = presentaciones.find((p) => p.id === item.presentacion_id);
			if (
				item.presentacion_id &&
				(!presentacion?.activo || presentacion.insumo_id !== item.insumo_id)
			) {
				error(400, 'Hay una presentación que ya no está disponible');
			}
			const grupo = agrupados.get(item.insumo_id) ?? { cantidad: 0, detalle: [] };
			grupo.cantidad += enUnidadBase(item.cantidad, presentacion?.factor ?? 1);
			if (presentacion) grupo.detalle.push(textoPresentacion(item.cantidad, presentacion.nombre));
			agrupados.set(item.insumo_id, grupo);
		}

		await db.transaction(async (tx) => {
			if (!(await verificarEmpleadoActivo(tx, empleado_id))) {
				error(400, 'Seleccioná un empleado activo');
			}
			for (const [insumo_id, { cantidad, detalle }] of agrupados) {
				await registrarMovimientoInsumoTx(tx, {
					insumo_id,
					tipo: 'ingreso',
					cantidad,
					empleado_id,
					deposito_id,
					usuario_id: user.id,
					motivo: [motivo, ...detalle].join(' · ')
				});
			}
		});

		requested(getInsumos, 1).refreshAll();
		getInsumosOpciones().refresh();
		getMovimientosInsumos({ limit: 100 }).refresh();
		return { success: true, cantidad: agrupados.size };
	}
);

export const getInsumoById = query(v.number(), async (id) => {
	await requirePermission('insumos', 'view');
	const [resultado] = await db
		.select({
			insumo: insumos,
			nombre_completo: nombreInsumo,
			unidad: unidadInsumo,
			tipo: { id: tipos_insumo.id, nombre: tipos_insumo.nombre },
			controla_stock: controlaStockInsumo,
			categoria: { id: categorias_insumos.id, nombre: categorias_insumos.nombre },
			proveedor: { id: proveedores.id, nombre: contactos.razon_social }
		})
		.from(insumos)
		.leftJoin(tipos_insumo, eq(insumos.tipo_id, tipos_insumo.id))
		.leftJoin(categorias_insumos, eq(insumos.categoria_id, categorias_insumos.id))
		.leftJoin(insumo_proveedores, esProveedorHabitual)
		.leftJoin(proveedores, eq(insumo_proveedores.proveedor_id, proveedores.id))
		.leftJoin(contactos, eq(proveedores.contacto_id, contactos.id))
		.where(eq(insumos.id, id))
		.limit(1);
	if (!resultado) error(404, 'Insumo no encontrado');

	const [[{ stock }], usos] = await Promise.all([
		db
			.select({ stock: saldoMovimientos })
			.from(movimientos_insumos)
			.where(eq(movimientos_insumos.insumo_id, id)),
		db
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

	const conImportes = await veImportesSesion('insumos');
	return {
		...(conImportes
			? resultado.insumo
			: ocultar(resultado.insumo, ['costo_unitario', 'flete_porcentaje'])),
		nombre_completo: resultado.nombre_completo,
		unidad: resultado.unidad,
		tipo: resultado.tipo,
		categoria: resultado.categoria,
		proveedor: resultado.proveedor,
		controla_stock: resultado.controla_stock,
		stock,
		usos
	};
});

async function exigirReferenciasInsumo(
	tx: Pick<Tx, 'select'>,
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

export const crearInsumo = form(InsumoSchema, async ({ copiar_de, ...data }) => {
	await requirePermission('insumos', 'create');
	const conImportes = await veImportesSesion('insumos');
	const catalogo = await resolverCatalogos(data.tipo, data.unidad);
	const datos = { ...normalizarOpcionales(data), marca: await marcaCanonica(data.marca) };
	const insumo = await db.transaction(async (tx) => {
		await exigirReferenciasInsumo(tx, data);
		const [creado] = await tx
			.insert(insumos)
			.values({
				...datos,
				flete_porcentaje: conImportes ? data.flete_porcentaje : 0,
				costo_unitario: conImportes ? costoConFlete(data.costo_unitario, data.flete_porcentaje) : 0,
				...catalogo,
				created_at: new Date(),
				updated_at: new Date()
			})
			.returning();
		if (data.proveedor_id) await asignarProveedorHabitualTx(tx, creado.id, data.proveedor_id);
		if (copiar_de) {
			const presentaciones = await tx
				.select({ nombre: insumo_presentaciones.nombre, factor: insumo_presentaciones.factor })
				.from(insumo_presentaciones)
				.where(
					and(
						eq(insumo_presentaciones.insumo_id, copiar_de),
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
	});
	getInsumos({}).refresh();
	getMarcasYVariantes().refresh();
	return { success: true, insumo };
});

export const actualizarInsumo = form(InsumoSchemaUpdate, async ({ id, ...data }) => {
	await requirePermission('insumos', 'edit');
	const conImportes = await veImportesSesion('insumos');
	const catalogo = await resolverCatalogos(data.tipo, data.unidad);
	await exigirReferenciasInsumo(db, data);
	await verificarUnidadDeGrupo({ id: Number(id) }, catalogo.unidad_id);
	const { flete_porcentaje: _flete, ...datos } = normalizarOpcionales(data);
	const [insumo] = await db
		.update(insumos)
		.set({
			...datos,
			...(conImportes
				? {
						flete_porcentaje: data.flete_porcentaje,
						costo_unitario: costoConFlete(data.costo_unitario, data.flete_porcentaje)
					}
				: {}),
			...catalogo,
			updated_at: new Date()
		})
		.where(eq(insumos.id, Number(id)))
		.returning();
	getInsumos({}).refresh();
	getMarcasYVariantes().refresh();
	return { success: true, insumo };
});

export const eliminarInsumo = command(v.number(), async (id) => {
	await requirePermission('insumos', 'delete');
	await db.update(insumos).set({ activo: false, updated_at: new Date() }).where(eq(insumos.id, id));
	await requested(getInsumos, 5).refreshAll();
	return { success: true };
});

export const importarInsumos = command(ImportarInsumosSchema, async (filas) => {
	await requirePermission('insumos', 'create');
	await requireImportes('insumos');
	for (const fila of filas) {
		const { proveedor_id, ...catalogo } = await resolverImportacion(fila);
		await verificarUnidadDeGrupo({ codigo: fila.codigo }, catalogo.unidad_id);
		const marca = await marcaCanonica(fila.marca);
		const costo_unitario = costoConFlete(fila.costo_unitario, fila.flete_porcentaje);
		await db.transaction(async (tx) => {
			const [insumo] = await tx
				.insert(insumos)
				.values({
					...normalizarOpcionales(fila),
					marca,
					costo_unitario,
					activo: fila.activo,
					...catalogo,
					created_at: new Date(),
					updated_at: new Date()
				})
				.onConflictDoUpdate({
					target: [insumos.empresa_id, insumos.codigo],
					set: {
						nombre: fila.nombre,
						marca,
						variante: fila.variante,
						tipo_id: catalogo.tipo_id,
						unidad_id: catalogo.unidad_id,
						costo_unitario,
						flete_porcentaje: fila.flete_porcentaje ?? 0,
						categoria_id: catalogo.categoria_id,
						observaciones: fila.observaciones,
						activo: fila.activo,
						updated_at: new Date()
					}
				})
				.returning({ id: insumos.id });
			if (proveedor_id) await asignarProveedorHabitualTx(tx, insumo.id, proveedor_id);
		});
	}
	getInsumos({}).refresh();
	getMarcasYVariantes().refresh();
	return { success: true, cantidad: filas.length };
});

export const getMarcasYVariantes = query(async () => {
	await requirePermission('insumos', 'view');
	return marcasYVariantes();
});

export const getTiposInsumo = query(async () => {
	const tipos = await db
		.select({ id: tipos_insumo.id, nombre: tipos_insumo.nombre })
		.from(tipos_insumo)
		.orderBy(tipos_insumo.nombre);
	return tipos;
});

export const getUnidadesInsumo = query(async () => {
	const unidades = await db
		.select({ id: unidades_medida.id, nombre: unidades_medida.nombre })
		.from(unidades_medida)
		.orderBy(unidades_medida.nombre);
	return unidades;
});

export const getCategoriasInsumo = query(async () => {
	const categorias = await db
		.select({ id: categorias_insumos.id, nombre: categorias_insumos.nombre })
		.from(categorias_insumos)
		.where(eq(categorias_insumos.activo, true))
		.orderBy(categorias_insumos.nombre);
	return categorias;
});

export const obtenerProveedores = query(async () => {
	return db
		.select({ id: proveedores.id, nombre: contactos.razon_social })
		.from(proveedores)
		.innerJoin(contactos, eq(proveedores.contacto_id, contactos.id))
		.where(eq(proveedores.activo, true))
		.orderBy(contactos.razon_social);
});
