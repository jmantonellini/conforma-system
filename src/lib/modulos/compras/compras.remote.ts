import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { and, asc, desc, eq, ilike, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import { coincideInsumo } from '#lib/modulos/insumos/insumos.server.ts';
import {
	comprobantes_compra,
	contactos,
	controlaStockInsumo,
	depositos,
	insumo_presentaciones,
	insumo_proveedores,
	insumos,
	movimientos_insumos,
	orden_compra_lineas,
	ordenes_compra,
	proveedores,
	recepcion_compra_lineas,
	recepciones_compra,
	nombreInsumo,
	unidadInsumo,
	empleados
} from '#lib/server/db/schema/index.ts';
import {
	ocultar,
	puedeVerImportes,
	requireImportes,
	requirePermission,
	tienePermiso
} from '#lib/server/auth/permissions.ts';
import { direction } from '#lib/server/listados.ts';
import {
	MENSAJE_TIPO_CAMBIO,
	MONEDAS,
	TIPO_CAMBIO_MINIMO,
	type Moneda
} from '#lib/utils/moneda.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import {
	convertirPrecio,
	costoDesdeCompra,
	enUnidadBase,
	textoPresentacion
} from '#lib/modulos/insumos/presentaciones.ts';
import { registrarCompraProveedorTx } from '#lib/modulos/insumos/proveedores.server.ts';
import { dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import {
	registrarMovimientoInsumoTx,
	verificarEmpleadoActivo
} from '#lib/modulos/insumos/inventario.server.ts';
import {
	actualizarEstadoPorRecepcionTx,
	listarOrdenesCompra,
	obtenerOrdenCompra,
	siguienteNumeroTx
} from './compras.server';
import {
	ENTREGAS_COMPRA,
	ESTADOS_EDITABLES,
	ESTADOS_ORDEN_COMPRA,
	ORDEN_ORDENES_COMPRA,
	formatearOrdenCompra
} from './tipos';

const texto = (maximo = 500) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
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

const LineaSchema = v.object({
	id: v.optional(id),
	insumo_id: v.optional(v.nullable(id)),
	presentacion_id: v.optional(v.nullable(id)),
	descripcion: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Cada renglón necesita una descripción'),
		v.maxLength(300)
	),
	codigo_proveedor: texto(60),
	unidad: texto(20),
	cantidad: v.pipe(v.number(), v.minValue(0.000001, 'La cantidad tiene que ser mayor a cero')),
	precio_unitario: v.optional(
		v.pipe(v.number(), v.minValue(0, 'El precio no puede ser negativo')),
		0
	)
});

const OrdenSchema = v.object({
	id: v.optional(id),
	proveedor_id: v.number('Elegí el proveedor'),
	fecha: fechaTexto,
	fecha_entrega: v.optional(fechaTexto),
	moneda: v.picklist(MONEDAS),
	responsable_id: v.optional(v.nullable(id)),
	condiciones: texto(300),
	lugar_entrega: texto(300),
	deposito_id: v.optional(id),
	observaciones: texto(1000),
	lineas: v.pipe(v.array(LineaSchema), v.minLength(1, 'Agregá al menos un renglón'))
});

export const guardarOrdenCompra = command(OrdenSchema, async (data) => {
	const user = await requirePermission('compras', data.id ? 'edit' : 'create');
	const veImportes = await puedeVerImportes(user, 'compras');
	const dolar = veImportes || data.moneda === 'USD' ? null : await dolarBNA();

	const ordenId = await db.transaction(async (tx) => {
		const anteriores = data.id
			? await tx
					.select({
						id: orden_compra_lineas.id,
						presentacion_id: orden_compra_lineas.presentacion_id,
						factor: orden_compra_lineas.factor,
						precio_unitario: orden_compra_lineas.precio_unitario
					})
					.from(orden_compra_lineas)
					.where(eq(orden_compra_lineas.orden_compra_id, data.id))
			: [];
		if (data.id) {
			const [actual] = await tx
				.select({ estado: ordenes_compra.estado })
				.from(ordenes_compra)
				.where(eq(ordenes_compra.id, data.id))
				.for('update');
			if (!actual) error(404, 'Orden de compra no encontrada');
			if (!ESTADOS_EDITABLES.includes(actual.estado)) {
				error(400, 'Solo se editan órdenes en borrador o enviadas sin recepciones');
			}
		}
		if (data.deposito_id) {
			const [deposito] = await tx
				.select({ id: depositos.id })
				.from(depositos)
				.where(eq(depositos.id, data.deposito_id))
				.limit(1);
			if (!deposito) error(400, 'Elegí otro depósito');
		}
		const insumosUsados = data.lineas.flatMap((l) => (l.insumo_id ? [l.insumo_id] : []));
		const costos = insumosUsados.length
			? await tx
					.select({
						id: insumos.id,
						costo: insumos.costo_unitario,
						flete: insumos.flete_porcentaje
					})
					.from(insumos)
					.where(inArray(insumos.id, insumosUsados))
			: [];
		if (costos.length !== new Set(insumosUsados).size) error(400, 'Hay un insumo que ya no existe');

		const presentacionIds = data.lineas.flatMap((l) => l.presentacion_id ?? []);
		const presentaciones = presentacionIds.length
			? await tx
					.select()
					.from(insumo_presentaciones)
					.where(inArray(insumo_presentaciones.id, presentacionIds))
			: [];
		const presentacionDe = (linea: (typeof data.lineas)[number]) => {
			if (!linea.presentacion_id) return null;
			const presentacion = presentaciones.find((p) => p.id === linea.presentacion_id);
			const yaEstaba = anteriores.some((a) => a.presentacion_id === linea.presentacion_id);
			if (
				!presentacion ||
				presentacion.insumo_id !== linea.insumo_id ||
				!(presentacion.activo || yaEstaba)
			) {
				error(400, `Elegí otra presentación para ${linea.descripcion}`);
			}
			return presentacion;
		};

		const precio = (linea: (typeof data.lineas)[number], factor: number) => {
			if (veImportes) return linea.precio_unitario;
			const previo = anteriores.find((a) => a.id === linea.id);
			if (previo) return (previo.precio_unitario / previo.factor) * factor;
			const insumo = costos.find((c) => c.id === linea.insumo_id);
			if (!insumo) return 0;
			const base = insumo.costo / (1 + insumo.flete / 100);
			return (convertirPrecio(base, 'USD', data.moneda, dolar?.venta) ?? 0) * factor;
		};
		const lineas = data.lineas.map((linea, posicion) => {
			const presentacion = presentacionDe(linea);
			const factor = presentacion?.factor ?? 1;
			return {
				posicion,
				insumo_id: linea.insumo_id ?? null,
				presentacion_id: presentacion?.id ?? null,
				factor,
				descripcion: linea.descripcion,
				codigo_proveedor: linea.codigo_proveedor || null,
				unidad: presentacion?.nombre ?? (linea.unidad || null),
				cantidad: linea.cantidad,
				precio_unitario: precio(linea, factor)
			};
		});
		const total = redondearPrecio(lineas.reduce((s, l) => s + l.cantidad * l.precio_unitario, 0));
		await exigirExistentes(tx, proveedores, data.proveedor_id, 'Proveedor no encontrado');
		await exigirExistentes(tx, empleados, data.responsable_id, 'Responsable no encontrado');
		const cabecera = {
			proveedor_id: data.proveedor_id,
			fecha: fechaDesdeInput(data.fecha),
			fecha_entrega: data.fecha_entrega ? fechaDesdeInput(data.fecha_entrega) : null,
			moneda: data.moneda,
			responsable_id: data.responsable_id ?? null,
			condiciones: data.condiciones || null,
			lugar_entrega: data.lugar_entrega || null,
			...(data.deposito_id ? { deposito_id: data.deposito_id } : {}),
			observaciones: data.observaciones || null,
			total
		};

		let ordenId = data.id;
		if (ordenId) {
			await tx.update(ordenes_compra).set(cabecera).where(eq(ordenes_compra.id, ordenId));
			await tx.delete(orden_compra_lineas).where(eq(orden_compra_lineas.orden_compra_id, ordenId));
		} else {
			const numero = await siguienteNumeroTx(tx);
			const [creada] = await tx
				.insert(ordenes_compra)
				.values({ ...cabecera, numero, creada_por: user.id })
				.returning({ id: ordenes_compra.id });
			ordenId = creada.id;
		}
		await tx
			.insert(orden_compra_lineas)
			.values(lineas.map((linea) => ({ ...linea, orden_compra_id: ordenId! })));
		return ordenId!;
	});

	if (data.id) await getOrdenCompra(ordenId).refresh();
	return { id: ordenId };
});

export const cambiarEstadoOrdenCompra = command(
	v.object({ id, accion: v.picklist(['enviar', 'cancelar', 'reabrir', 'cerrar']) }),
	async ({ id: ordenId, accion }) => {
		await requirePermission('compras', 'edit');
		await db.transaction(async (tx) => {
			const [orden] = await tx
				.select({ estado: ordenes_compra.estado })
				.from(ordenes_compra)
				.where(eq(ordenes_compra.id, ordenId))
				.for('update');
			if (!orden) error(404, 'Orden de compra no encontrada');
			const [{ recibido }] = await tx
				.select({
					recibido: sql<number>`coalesce(sum(${orden_compra_lineas.cantidad_recibida}), 0)`.mapWith(
						Number
					)
				})
				.from(orden_compra_lineas)
				.where(eq(orden_compra_lineas.orden_compra_id, ordenId));

			const cambios = {
				enviar: () => {
					if (orden.estado !== 'borrador') error(400, 'La orden ya fue enviada');
					return { estado: 'enviada' as const, enviada_at: new Date() };
				},
				cancelar: () => {
					if (!['borrador', 'enviada'].includes(orden.estado) || recibido > 0) {
						error(400, 'No se puede cancelar una orden con mercadería recibida: cerrala');
					}
					return { estado: 'cancelada' as const };
				},
				cerrar: () => {
					if (orden.estado !== 'parcial') error(400, 'Solo se cierran órdenes recibidas en parte');
					return { estado: 'recibida' as const };
				},
				reabrir: () => {
					if (orden.estado !== 'cancelada') error(400, 'Solo se reabren órdenes canceladas');
					return { estado: 'borrador' as const, enviada_at: null };
				}
			};
			await tx.update(ordenes_compra).set(cambios[accion]()).where(eq(ordenes_compra.id, ordenId));
		});
		await getOrdenCompra(ordenId).refresh();
	}
);

export const eliminarOrdenCompra = command(id, async (ordenId) => {
	await requirePermission('compras', 'delete');
	const [borrada] = await db
		.delete(ordenes_compra)
		.where(and(eq(ordenes_compra.id, ordenId), eq(ordenes_compra.estado, 'borrador')))
		.returning({ id: ordenes_compra.id });
	if (!borrada) error(400, 'Solo se eliminan órdenes en borrador; las demás se cancelan');
});

export const registrarRecepcion = command(
	v.object({
		orden_id: id,
		fecha: fechaTexto,
		remito: texto(60),
		observaciones: texto(500),
		recibio_id: v.number('Indicá quién recibió la mercadería'),
		deposito_id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
		actualizar_costos: v.optional(v.boolean(), false),
		tipo_cambio: v.optional(
			v.pipe(v.number(), v.minValue(TIPO_CAMBIO_MINIMO, MENSAJE_TIPO_CAMBIO))
		),
		lineas: v.array(v.object({ linea_id: id, cantidad: v.pipe(v.number(), v.minValue(0)) }))
	}),
	async (data) => {
		const user = await requirePermission('compras', 'edit');
		if (data.actualizar_costos) await requireImportes('compras');
		const recibidas = data.lineas.filter((linea) => linea.cantidad > 0);
		if (!recibidas.length) error(400, 'Indicá cuánto llegó de al menos un renglón');

		await db.transaction(async (tx) => {
			const [orden] = await tx
				.select({
					numero: ordenes_compra.numero,
					estado: ordenes_compra.estado,
					moneda: ordenes_compra.moneda,
					proveedor_id: ordenes_compra.proveedor_id
				})
				.from(ordenes_compra)
				.where(eq(ordenes_compra.id, data.orden_id))
				.for('update');
			if (!orden) error(404, 'Orden de compra no encontrada');
			if (!['enviada', 'parcial', 'borrador'].includes(orden.estado)) {
				error(400, 'La orden no está abierta para recibir mercadería');
			}
			if (!(await verificarEmpleadoActivo(tx, data.recibio_id))) {
				error(400, 'Elegí un empleado activo');
			}
			if (data.actualizar_costos && orden.moneda === 'ARS' && !data.tipo_cambio) {
				error(400, 'Indicá el tipo de cambio para pasar los costos a dólares');
			}
			const lineas = await tx
				.select({
					id: orden_compra_lineas.id,
					insumo_id: orden_compra_lineas.insumo_id,
					presentacion_id: orden_compra_lineas.presentacion_id,
					unidad: orden_compra_lineas.unidad,
					codigo_proveedor: orden_compra_lineas.codigo_proveedor,
					factor: orden_compra_lineas.factor,
					flete: insumos.flete_porcentaje,
					precio_unitario: orden_compra_lineas.precio_unitario,
					controla_stock: sql<boolean>`coalesce(${controlaStockInsumo}, false)`
				})
				.from(orden_compra_lineas)
				.leftJoin(insumos, eq(insumos.id, orden_compra_lineas.insumo_id))
				.where(eq(orden_compra_lineas.orden_compra_id, data.orden_id));

			const [recepcion] = await tx
				.insert(recepciones_compra)
				.values({
					orden_compra_id: data.orden_id,
					fecha: fechaDesdeInput(data.fecha),
					remito: data.remito || null,
					observaciones: data.observaciones || null,
					recibio_id: data.recibio_id,
					usuario_id: user.id
				})
				.returning({ id: recepciones_compra.id });
			const motivo = `Recepción ${formatearOrdenCompra(orden.numero)}${data.remito ? ` · remito ${data.remito}` : ''}`;

			for (const recibida of recibidas) {
				const linea = lineas.find((l) => l.id === recibida.linea_id);
				if (!linea) error(400, 'Hay un renglón que no pertenece a la orden');
				const movimiento =
					linea.insumo_id && linea.controla_stock
						? await registrarMovimientoInsumoTx(tx, {
								insumo_id: linea.insumo_id,
								tipo: 'ingreso',
								cantidad: enUnidadBase(recibida.cantidad, linea.factor),
								empleado_id: data.recibio_id,
								usuario_id: user.id,
								deposito_id: data.deposito_id,
								motivo:
									linea.presentacion_id && linea.unidad
										? `${motivo} · ${textoPresentacion(recibida.cantidad, linea.unidad)}`
										: motivo
							})
						: null;
				await tx.insert(recepcion_compra_lineas).values({
					recepcion_id: recepcion.id,
					linea_id: linea.id,
					cantidad: recibida.cantidad,
					movimiento_id: movimiento?.id ?? null
				});
				await tx
					.update(orden_compra_lineas)
					.set({
						cantidad_recibida: sql`${orden_compra_lineas.cantidad_recibida} + ${recibida.cantidad}`
					})
					.where(eq(orden_compra_lineas.id, linea.id));
				if (linea.insumo_id) {
					await registrarCompraProveedorTx(tx, {
						insumo_id: linea.insumo_id,
						proveedor_id: orden.proveedor_id,
						codigo_proveedor: linea.codigo_proveedor,
						presentacion_id: linea.presentacion_id,
						precio_base: linea.precio_unitario / linea.factor,
						moneda: orden.moneda,
						fecha: fechaDesdeInput(data.fecha)
					});
				}
				if (data.actualizar_costos && linea.insumo_id && linea.precio_unitario > 0) {
					const costo = costoDesdeCompra({
						precio: linea.precio_unitario,
						factor: linea.factor,
						moneda: orden.moneda,
						tipoCambio: data.tipo_cambio,
						flete: linea.flete ?? 0
					});
					if (costo !== null) {
						await tx
							.update(insumos)
							.set({ costo_unitario: costo })
							.where(eq(insumos.id, linea.insumo_id));
					}
				}
			}
			await actualizarEstadoPorRecepcionTx(tx, data.orden_id);
		});
		await getOrdenCompra(data.orden_id).refresh();
	}
);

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
