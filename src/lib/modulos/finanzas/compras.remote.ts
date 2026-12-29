import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { condicionPeriodo, direction, ordenSegun } from '#lib/server/listados.ts';
import { ORDEN_COMPRAS, type OrdenCompras } from './tipos';
import type { AnyColumn, SQL } from 'drizzle-orm';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import {
	comprobante_compra_cuentas,
	comprobantes_compra,
	contactos,
	cuentas_contables,
	orden_pago_imputaciones,
	ordenes_compra,
	ordenes_pago,
	proveedores,
	regimenes_retencion
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { historialAuditoria, registrarAuditoria } from '#lib/server/auditoria.ts';
import { MONEDAS, TIPO_CAMBIO_MINIMO, type Moneda } from '#lib/utils/moneda.ts';
import { fechaDesdeInput, formatearFecha } from '#lib/utils/fechas.ts';
import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
import { esCuitValido } from '#lib/utils/cuit.ts';
import {
	categoriaDeCuentasTx,
	esCredito,
	guardarImputacionesTx,
	imputadoComprobante,
	pendienteDeProveedor,
	saldoComprobante
} from './compras.server';
import {
	CATEGORIAS_COMPRA,
	CONDICIONES_IVA,
	ETIQUETA_CATEGORIA,
	TIPOS_COMPROBANTE_COMPRA,
	formatearComprobante,
	formatearOrdenPago
} from './tipos';
import { ref } from './sql.server';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
const monto = v.optional(
	v.pipe(v.number(), v.minValue(0, 'Los importes no pueden ser negativos')),
	0
);

const LIMITE_SELECTOR = 1000;

const datosProveedor = {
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

export const getProveedoresFinanzas = query(
	v.object({ busqueda: v.optional(v.string(), ''), incluir: v.optional(v.number()) }),
	async ({ busqueda, incluir }) => {
		await requirePermission('finanzas', 'view');
		const termino = busqueda ? `%${busqueda}%` : null;
		const deuda = db.$with('deuda').as(
			db
				.select({
					proveedor_id: comprobantes_compra.proveedor_id,
					saldo:
						sql<number>`sum(case when ${esCredito} then -${saldoComprobante} else ${saldoComprobante} end)`.as(
							'saldo'
						)
				})
				.from(comprobantes_compra)
				.where(
					and(
						eq(comprobantes_compra.anulado, false),
						eq(comprobantes_compra.moneda, 'ARS'),
						sql`${saldoComprobante} > 0.009`
					)
				)
				.groupBy(comprobantes_compra.proveedor_id)
		);
		return db
			.with(deuda)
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
);

export const getCondicionesProveedor = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [condiciones] = await db
		.select({
			plazo_pago_dias: proveedores.plazo_pago_dias,
			categoria_gasto: proveedores.categoria_gasto
		})
		.from(proveedores)
		.where(eq(proveedores.id, id));
	if (!condiciones) return null;
	const [ultima] = await db
		.select({ cuenta_id: comprobante_compra_cuentas.cuenta_contable_id })
		.from(comprobante_compra_cuentas)
		.innerJoin(
			comprobantes_compra,
			eq(comprobantes_compra.id, comprobante_compra_cuentas.comprobante_id)
		)
		.innerJoin(
			cuentas_contables,
			eq(cuentas_contables.id, comprobante_compra_cuentas.cuenta_contable_id)
		)
		.where(
			and(
				eq(comprobantes_compra.proveedor_id, id),
				eq(comprobantes_compra.anulado, false),
				eq(cuentas_contables.activa, true)
			)
		)
		.orderBy(
			desc(comprobantes_compra.fecha),
			desc(comprobantes_compra.id),
			desc(comprobante_compra_cuentas.importe)
		)
		.limit(1);
	return { ...condiciones, cuenta_sugerida: ultima?.cuenta_id ?? null };
});

export const getRegimenes = query(async () => {
	await requirePermission('finanzas', 'view');
	return db
		.select()
		.from(regimenes_retencion)
		.orderBy(desc(regimenes_retencion.activo), asc(regimenes_retencion.codigo));
});

const RegimenSchema = v.object({
	id: v.number(),
	descripcion: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(120)),
	minimo_no_sujeto: v.pipe(v.number(), v.minValue(0)),
	alicuota_inscripto: v.pipe(v.number(), v.minValue(0), v.maxValue(100)),
	alicuota_no_inscripto: v.pipe(v.number(), v.minValue(0), v.maxValue(100)),
	minimo_retencion: v.pipe(v.number(), v.minValue(0)),
	activo: v.boolean()
});

export const guardarRegimen = command(RegimenSchema, async ({ id, ...datos }) => {
	await requirePermission('finanzas', 'edit');
	await db.update(regimenes_retencion).set(datos).where(eq(regimenes_retencion.id, id));
	await getRegimenes().refresh();
});

const ProveedorRapidoSchema = v.object({
	cuit: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.transform((c) => c.replace(/\D/g, ''))
		),
		''
	),
	razon_social: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Indicá la razón social'),
		v.maxLength(150)
	),
	condicion_iva: v.picklist(CONDICIONES_IVA),
	regimen_ganancias: texto(10)
});

export const crearProveedorRapido = command(ProveedorRapidoSchema, async (data) => {
	await requirePermission('finanzas', 'create');
	if (data.cuit && !esCuitValido(data.cuit)) error(400, 'El CUIT no es válido');
	const id = await db.transaction(async (tx) => {
		const [existente] = data.cuit
			? await tx.select().from(contactos).where(eq(contactos.cuit, data.cuit))
			: [];
		const contacto =
			existente ??
			(
				await tx
					.insert(contactos)
					.values({ razon_social: data.razon_social, cuit: data.cuit || null })
					.returning()
			)[0];
		const [ya] = await tx
			.select({ id: proveedores.id })
			.from(proveedores)
			.where(eq(proveedores.contacto_id, contacto.id));
		if (ya) {
			await tx
				.update(proveedores)
				.set({
					condicion_iva: data.condicion_iva,
					regimen_ganancias: data.regimen_ganancias || null
				})
				.where(eq(proveedores.id, ya.id));
			return ya.id;
		}
		const [proveedor] = await tx
			.insert(proveedores)
			.values({
				contacto_id: contacto.id,
				condicion_iva: data.condicion_iva,
				regimen_ganancias: data.regimen_ganancias || null
			})
			.returning({ id: proveedores.id });
		return proveedor.id;
	});
	return { id };
});

const FiscalSchema = v.object({
	id: v.number(),
	condicion_iva: v.picklist(CONDICIONES_IVA),
	regimen_ganancias: texto(10),
	excluido_ganancias: v.boolean(),
	plazo_pago_dias: v.optional(
		v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(365)))
	),
	categoria_gasto: v.optional(v.nullable(v.picklist(CATEGORIAS_COMPRA))),
	cbu: texto(30),
	alias: texto(40)
});

export const guardarDatosFiscales = command(FiscalSchema, async ({ id, ...datos }) => {
	await requirePermission('finanzas', 'edit');
	await db.transaction(async (tx) => {
		await tx
			.update(proveedores)
			.set({
				...datos,
				regimen_ganancias: datos.regimen_ganancias || null,
				cbu: datos.cbu || null,
				alias: datos.alias || null
			})
			.where(eq(proveedores.id, id));
		if (datos.plazo_pago_dias) {
			await tx
				.update(comprobantes_compra)
				.set({
					fecha_vencimiento: sql`${comprobantes_compra.fecha} + make_interval(days => ${datos.plazo_pago_dias})`
				})
				.where(
					and(
						pendienteDeProveedor(id),
						sql`(${comprobantes_compra.fecha_vencimiento} is null or ${comprobantes_compra.fecha_vencimiento} = ${comprobantes_compra.fecha})`
					)
				);
		}
		if (datos.categoria_gasto) {
			await tx
				.update(comprobantes_compra)
				.set({ categoria: datos.categoria_gasto })
				.where(
					and(eq(comprobantes_compra.proveedor_id, id), eq(comprobantes_compra.categoria, 'otros'))
				);
		}
	});
	await getCondicionesProveedor(id).refresh();
	await getCuentaProveedor(id).refresh();
});

const ComprobanteSchema = v.object({
	proveedor_id: v.number('Elegí el proveedor'),
	tipo: v.picklist(TIPOS_COMPROBANTE_COMPRA),
	punto_venta: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(99999))),
	numero: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(99999999))),
	fecha: fechaTexto,
	fecha_vencimiento: v.optional(fechaTexto),
	moneda: v.picklist(MONEDAS),
	tipo_cambio: v.optional(v.pipe(v.number(), v.minValue(TIPO_CAMBIO_MINIMO))),
	neto_gravado: monto,
	iva_21: monto,
	iva_105: monto,
	iva_27: monto,
	no_gravado: monto,
	exento: monto,
	percepcion_iva: monto,
	percepcion_iibb: monto,
	otros_impuestos: monto,
	categoria: v.picklist(CATEGORIAS_COMPRA),
	descripcion: texto(300),
	regimen_ganancias: texto(10),
	orden_compra_id: v.optional(v.number()),
	imputaciones: v.optional(
		v.pipe(
			v.array(
				v.object({
					cuenta_id: v.number('Elegí la cuenta contable'),
					importe: v.pipe(v.number(), v.gtValue(0, 'Indicá el importe de cada cuenta contable'))
				})
			),
			v.maxLength(20)
		),
		[]
	)
});

type DatosComprobante = v.InferOutput<typeof ComprobanteSchema>;

const totalDe = (data: DatosComprobante) =>
	redondearPrecio(
		data.neto_gravado +
			data.iva_21 +
			data.iva_105 +
			data.iva_27 +
			data.no_gravado +
			data.exento +
			data.percepcion_iva +
			data.percepcion_iibb +
			data.otros_impuestos
	);

const netoDe = (data: DatosComprobante) =>
	redondearPrecio(data.neto_gravado + data.no_gravado + data.exento);

async function validarComprobante(data: DatosComprobante, id?: number) {
	await exigirExistentes(db, proveedores, data.proveedor_id, 'Proveedor no encontrado');
	const repetido =
		data.numero !== undefined
			? await db
					.select({ id: comprobantes_compra.id })
					.from(comprobantes_compra)
					.where(
						and(
							eq(comprobantes_compra.proveedor_id, data.proveedor_id),
							eq(comprobantes_compra.tipo, data.tipo),
							eq(comprobantes_compra.punto_venta, data.punto_venta ?? 0),
							eq(comprobantes_compra.numero, data.numero),
							eq(comprobantes_compra.anulado, false),
							id ? ne(comprobantes_compra.id, id) : undefined
						)
					)
			: [];
	if (repetido.length) error(400, 'Ese comprobante ya está cargado para el proveedor');
	if (!data.orden_compra_id) return;
	const [orden] = await db
		.select({ proveedor_id: ordenes_compra.proveedor_id })
		.from(ordenes_compra)
		.where(eq(ordenes_compra.id, data.orden_compra_id));
	if (orden?.proveedor_id !== data.proveedor_id) {
		error(400, 'La orden de compra es de otro proveedor');
	}
}

export const crearComprobante = command(ComprobanteSchema, async ({ imputaciones, ...datos }) => {
	const data = { ...datos, imputaciones };
	const user = await requirePermission('finanzas', 'create');
	const total = totalDe(data);
	if (total <= 0) error(400, 'El comprobante no tiene importes');
	await validarComprobante(data);
	const comprobante = await db.transaction(async (tx) => {
		const [creado] = await tx
			.insert(comprobantes_compra)
			.values({
				...datos,
				categoria: await categoriaDeCuentasTx(tx, imputaciones, datos.categoria),
				punto_venta: data.punto_venta ?? 0,
				numero: data.numero ?? null,
				fecha: fechaDesdeInput(data.fecha),
				fecha_vencimiento: data.fecha_vencimiento ? fechaDesdeInput(data.fecha_vencimiento) : null,
				tipo_cambio: data.moneda === 'USD' ? (data.tipo_cambio ?? null) : null,
				total,
				descripcion: data.descripcion || null,
				regimen_ganancias: data.regimen_ganancias || null,
				orden_compra_id: data.orden_compra_id ?? null,
				usuario_id: user.id
			})
			.returning({ id: comprobantes_compra.id });
		await guardarImputacionesTx(tx, creado.id, netoDe(data), imputaciones);
		return creado;
	});
	await Promise.all([
		getCondicionesProveedor(data.proveedor_id).refresh(),
		getComprobantesPendientes(data.proveedor_id).refresh(),
		getCuentaProveedor(data.proveedor_id).refresh()
	]);
	return { id: comprobante.id };
});

const EdicionSchema = v.object({ id: v.number(), ...ComprobanteSchema.entries });

export const editarComprobante = command(EdicionSchema, async ({ id, ...data }) => {
	const user = await requirePermission('finanzas', 'edit');
	const proveedorId = await db.transaction(async (tx) => {
		const [actual] = await tx
			.select()
			.from(comprobantes_compra)
			.where(eq(comprobantes_compra.id, id))
			.for('update');
		if (!actual) error(404, 'Comprobante no encontrado');
		if (actual.anulado) error(400, 'El comprobante está anulado');
		const [{ imputado }] = await tx
			.select({ imputado: imputadoComprobante })
			.from(comprobantes_compra)
			.where(eq(comprobantes_compra.id, id));
		const conPagos = imputado > 0.009 || actual.pagado_previo > 0.009;
		const definitivo = {
			...data,
			proveedor_id: actual.proveedor_id,
			tipo: conPagos ? actual.tipo : data.tipo
		};
		await validarComprobante(definitivo, id);
		const total = totalDe(data);
		if (!conPagos && total <= 0) error(400, 'El comprobante no tiene importes');
		const cambios = {
			punto_venta: data.punto_venta ?? 0,
			numero: data.numero ?? null,
			fecha: fechaDesdeInput(data.fecha),
			fecha_vencimiento: data.fecha_vencimiento ? fechaDesdeInput(data.fecha_vencimiento) : null,
			categoria: await categoriaDeCuentasTx(tx, data.imputaciones, data.categoria),
			descripcion: data.descripcion || null,
			orden_compra_id: data.orden_compra_id ?? null,
			...(conPagos
				? {}
				: {
						tipo: data.tipo,
						moneda: data.moneda,
						tipo_cambio: data.moneda === 'USD' ? (data.tipo_cambio ?? null) : null,
						neto_gravado: data.neto_gravado,
						iva_21: data.iva_21,
						iva_105: data.iva_105,
						iva_27: data.iva_27,
						no_gravado: data.no_gravado,
						exento: data.exento,
						percepcion_iva: data.percepcion_iva,
						percepcion_iibb: data.percepcion_iibb,
						otros_impuestos: data.otros_impuestos,
						regimen_ganancias: data.regimen_ganancias || null,
						total
					})
		};
		const [nuevo] = await tx
			.update(comprobantes_compra)
			.set(cambios)
			.where(eq(comprobantes_compra.id, id))
			.returning();
		const anteriores = await tx
			.select({
				cuenta_id: comprobante_compra_cuentas.cuenta_contable_id,
				importe: comprobante_compra_cuentas.importe
			})
			.from(comprobante_compra_cuentas)
			.where(eq(comprobante_compra_cuentas.comprobante_id, id));
		await guardarImputacionesTx(
			tx,
			id,
			redondearPrecio(nuevo.neto_gravado + nuevo.no_gravado + nuevo.exento),
			data.imputaciones
		);
		const firma = (lista: typeof anteriores) =>
			lista
				.map((i) => `${i.cuenta_id}:${i.importe}`)
				.sort()
				.join();
		const codigo = (c: typeof actual) => formatearComprobante(c.tipo, c.punto_venta, c.numero);
		const detalle = [
			codigo(actual) !== codigo(nuevo) && `${codigo(actual)} → ${codigo(nuevo)}`,
			actual.fecha.getTime() !== nuevo.fecha.getTime() &&
				`Fecha: ${formatearFecha(actual.fecha)} → ${formatearFecha(nuevo.fecha)}`,
			actual.fecha_vencimiento?.getTime() !== nuevo.fecha_vencimiento?.getTime() &&
				`Vencimiento: ${formatearFecha(actual.fecha_vencimiento) || 'sin fecha'} → ${formatearFecha(nuevo.fecha_vencimiento) || 'sin fecha'}`,
			actual.total !== nuevo.total &&
				`Total: ${formatearMoneda(actual.total, actual.moneda)} → ${formatearMoneda(nuevo.total, nuevo.moneda)}`,
			actual.categoria !== nuevo.categoria &&
				`Categoría: ${ETIQUETA_CATEGORIA[actual.categoria]} → ${ETIQUETA_CATEGORIA[nuevo.categoria]}`,
			firma(anteriores) !== firma(data.imputaciones) && 'Cuentas contables modificadas',
			actual.descripcion !== nuevo.descripcion && 'Detalle modificado'
		].filter(Boolean);
		if (detalle.length) {
			await registrarAuditoria(tx, {
				entidad: 'comprobante_compra',
				entidadId: id,
				usuarioId: user.id,
				accion: 'edicion',
				detalle: detalle.join(' · ')
			});
		}
		return actual.proveedor_id;
	});
	await Promise.all([
		getComprobante(id).refresh(),
		getCondicionesProveedor(proveedorId).refresh(),
		getComprobantesPendientes(proveedorId).refresh(),
		getCuentaProveedor(proveedorId).refresh()
	]);
});

export const anularComprobante = command(v.number(), async (id) => {
	await requirePermission('finanzas', 'delete');
	const [comprobante] = await db
		.select({
			id: comprobantes_compra.id,
			proveedor_id: comprobantes_compra.proveedor_id,
			imputado: imputadoComprobante
		})
		.from(comprobantes_compra)
		.where(eq(comprobantes_compra.id, id));
	if (!comprobante) error(404, 'Comprobante no encontrado');
	if (comprobante.imputado > 0) {
		error(400, 'El comprobante tiene pagos: anulá primero las órdenes de pago');
	}
	await db.update(comprobantes_compra).set({ anulado: true }).where(eq(comprobantes_compra.id, id));
	await Promise.all([
		getComprobante(id).refresh(),
		getCuentaProveedor(comprobante.proveedor_id).refresh()
	]);
});

const columnasComprobante = {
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

const conCodigo = <
	T extends {
		tipo: (typeof TIPOS_COMPROBANTE_COMPRA)[number];
		punto_venta: number | null;
		numero: number | null;
	}
>(
	fila: T
) => ({ ...fila, codigo: formatearComprobante(fila.tipo, fila.punto_venta, fila.numero) });

export const getComprobantesPendientes = query(v.number(), async (proveedorId) => {
	await requirePermission('finanzas', 'view');
	const filas = await db
		.select(columnasComprobante)
		.from(comprobantes_compra)
		.where(pendienteDeProveedor(proveedorId))
		.orderBy(asc(comprobantes_compra.fecha), asc(comprobantes_compra.id));
	return filas.map(conCodigo);
});

const ComprobantesSchema = v.object({
	busqueda: texto(80),
	estado: v.optional(v.picklist(['todos', 'pendientes', 'vencidos']), 'todos'),
	categorias: v.optional(v.array(v.picklist(CATEGORIAS_COMPRA))),
	sort: v.optional(v.picklist(ORDEN_COMPRAS)),
	monedas: v.optional(v.array(v.picklist(MONEDAS))),
	fecha: v.optional(v.string()),
	direction,
	exportar: v.optional(v.boolean()),
	pagina: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
});

export const getComprobantes = query(ComprobantesSchema, async (filtros) => {
	const { busqueda, estado, pagina } = filtros;
	await requirePermission('finanzas', 'view');
	const limite = filtros.exportar ? 20000 : 50;
	const termino = busqueda ? `%${busqueda}%` : null;
	const condicion = and(
		termino
			? sql`(${contactos.razon_social} ilike ${termino} or ${comprobantes_compra.descripcion} ilike ${termino} or ${comprobantes_compra.numero}::text like ${termino})`
			: undefined,
		estado !== 'todos'
			? and(eq(comprobantes_compra.anulado, false), sql`${saldoComprobante} > 0.009`)
			: undefined,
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
		saldo: [saldoComprobante]
	};
	const [filas, [{ total }], [totales]] = await Promise.all([
		db
			.select({
				...columnasComprobante,
				proveedor_id: comprobantes_compra.proveedor_id,
				proveedor: contactos.razon_social
			})
			.from(comprobantes_compra)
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
			.select({ total: sql<number>`count(*)`.mapWith(Number) })
			.from(comprobantes_compra)
			.innerJoin(proveedores, eq(proveedores.id, comprobantes_compra.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(condicion),
		db
			.select({
				pendiente:
					sql<number>`coalesce(sum(case when ${esCredito} then -${saldoComprobante} else ${saldoComprobante} end) filter (where ${comprobantes_compra.moneda} = 'ARS'), 0)`.mapWith(
						Number
					),
				vencido:
					sql<number>`coalesce(sum(${saldoComprobante}) filter (where ${comprobantes_compra.moneda} = 'ARS' and not (${esCredito}) and ${comprobantes_compra.fecha_vencimiento} < now()), 0)`.mapWith(
						Number
					),
				proximos:
					sql<number>`coalesce(sum(${saldoComprobante}) filter (where ${comprobantes_compra.moneda} = 'ARS' and not (${esCredito}) and ${comprobantes_compra.fecha_vencimiento} between now() and now() + interval '7 days'), 0)`.mapWith(
						Number
					)
			})
			.from(comprobantes_compra)
			.where(and(eq(comprobantes_compra.anulado, false), sql`${saldoComprobante} > 0.009`))
	]);
	return {
		data: filas.map(conCodigo),
		total,
		paginas: Math.max(1, Math.ceil(total / limite)),
		pagina,
		totales
	};
});

export const getComprobante = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [comprobante] = await db
		.select({
			...columnasComprobante,
			tipo_cambio: comprobantes_compra.tipo_cambio,
			iva_21: comprobantes_compra.iva_21,
			iva_105: comprobantes_compra.iva_105,
			iva_27: comprobantes_compra.iva_27,
			percepcion_iva: comprobantes_compra.percepcion_iva,
			percepcion_iibb: comprobantes_compra.percepcion_iibb,
			otros_impuestos: comprobantes_compra.otros_impuestos,
			regimen_ganancias: comprobantes_compra.regimen_ganancias,
			saldo_inicial: comprobantes_compra.saldo_inicial,
			pagado_previo: comprobantes_compra.pagado_previo,
			created_at: comprobantes_compra.created_at,
			proveedor_id: comprobantes_compra.proveedor_id,
			orden_compra_id: comprobantes_compra.orden_compra_id,
			proveedor: contactos.razon_social,
			cuit: contactos.cuit
		})
		.from(comprobantes_compra)
		.innerJoin(proveedores, eq(proveedores.id, comprobantes_compra.proveedor_id))
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(eq(comprobantes_compra.id, id));
	if (!comprobante) error(404, 'Comprobante no encontrado');
	const pagosComprobante = await db
		.select({
			id: ordenes_pago.id,
			numero: ordenes_pago.numero,
			fecha: ordenes_pago.fecha,
			anulado: ordenes_pago.anulado,
			importe: orden_pago_imputaciones.importe
		})
		.from(orden_pago_imputaciones)
		.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_imputaciones.orden_pago_id))
		.where(eq(orden_pago_imputaciones.comprobante_id, id))
		.orderBy(ordenes_pago.fecha);
	const imputaciones = await db
		.select({
			cuenta_id: comprobante_compra_cuentas.cuenta_contable_id,
			codigo: cuentas_contables.codigo,
			nombre: cuentas_contables.nombre,
			importe: comprobante_compra_cuentas.importe
		})
		.from(comprobante_compra_cuentas)
		.innerJoin(
			cuentas_contables,
			eq(cuentas_contables.id, comprobante_compra_cuentas.cuenta_contable_id)
		)
		.where(eq(comprobante_compra_cuentas.comprobante_id, id))
		.orderBy(asc(comprobante_compra_cuentas.id));
	return {
		imputaciones,
		...conCodigo(comprobante),
		historial: await historialAuditoria('comprobante_compra', [id]),
		pagos: pagosComprobante.map((p) => ({ ...p, codigo: formatearOrdenPago(p.numero) }))
	};
});

export const getCuentasProveedores = query(v.optional(v.string(), ''), async (busqueda) => {
	await requirePermission('finanzas', 'view');
	const termino = busqueda ? `%${busqueda}%` : null;
	const [deudas, anticipos] = await Promise.all([
		db
			.select({
				proveedor_id: comprobantes_compra.proveedor_id,
				moneda: comprobantes_compra.moneda,
				comprobantes: sql<number>`count(*)`.mapWith(Number),
				saldo:
					sql<number>`sum(case when ${esCredito} then -${saldoComprobante} else ${saldoComprobante} end)`.mapWith(
						Number
					),
				vencido:
					sql<number>`coalesce(sum(${saldoComprobante}) filter (where not (${esCredito}) and ${comprobantes_compra.fecha_vencimiento} < now()), 0)`.mapWith(
						Number
					),
				proximo_vencimiento: sql<Date | null>`min(${comprobantes_compra.fecha_vencimiento}) filter (where not (${esCredito}))`
			})
			.from(comprobantes_compra)
			.where(and(eq(comprobantes_compra.anulado, false), sql`${saldoComprobante} > 0.009`))
			.groupBy(comprobantes_compra.proveedor_id, comprobantes_compra.moneda),
		anticiposPorProveedor()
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
});

function anticiposPorProveedor(proveedorId?: number) {
	const imputado = sql<number>`coalesce((select sum(${ref(orden_pago_imputaciones.importe)}) from ${orden_pago_imputaciones} join ${comprobantes_compra} c on c.id = ${ref(orden_pago_imputaciones.comprobante_id)} where ${ref(orden_pago_imputaciones.orden_pago_id)} = ${ref(ordenes_pago.id)} and c.tipo not like 'NC%'), 0) - coalesce((select sum(${ref(orden_pago_imputaciones.importe)}) from ${orden_pago_imputaciones} join ${comprobantes_compra} c on c.id = ${ref(orden_pago_imputaciones.comprobante_id)} where ${ref(orden_pago_imputaciones.orden_pago_id)} = ${ref(ordenes_pago.id)} and c.tipo like 'NC%'), 0)`;
	return db
		.select({
			proveedor_id: ordenes_pago.proveedor_id,
			moneda: ordenes_pago.moneda,
			saldo: sql<number>`sum(${ordenes_pago.total} - (${imputado}))`.mapWith(Number)
		})
		.from(ordenes_pago)
		.where(
			and(
				eq(ordenes_pago.anulado, false),
				proveedorId ? eq(ordenes_pago.proveedor_id, proveedorId) : undefined,
				sql`${ordenes_pago.total} - (${imputado}) > 0.009`
			)
		)
		.groupBy(ordenes_pago.proveedor_id, ordenes_pago.moneda);
}

export const getCuentaProveedor = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [proveedor] = await db
		.select(datosProveedor)
		.from(proveedores)
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(eq(proveedores.id, id));
	if (!proveedor) error(404, 'Proveedor no encontrado');
	const [pendientes, ultimos, pagos, anticipos] = await Promise.all([
		db
			.select(columnasComprobante)
			.from(comprobantes_compra)
			.where(pendienteDeProveedor(id))
			.orderBy(asc(comprobantes_compra.fecha)),
		db
			.select(columnasComprobante)
			.from(comprobantes_compra)
			.where(eq(comprobantes_compra.proveedor_id, id))
			.orderBy(desc(comprobantes_compra.fecha))
			.limit(30),
		db
			.select({
				id: ordenes_pago.id,
				numero: ordenes_pago.numero,
				fecha: ordenes_pago.fecha,
				moneda: ordenes_pago.moneda,
				total: ordenes_pago.total,
				anulado: ordenes_pago.anulado
			})
			.from(ordenes_pago)
			.where(eq(ordenes_pago.proveedor_id, id))
			.orderBy(desc(ordenes_pago.fecha), desc(ordenes_pago.numero))
			.limit(30),
		anticiposPorProveedor(id)
	]);
	return {
		proveedor,
		pendientes: pendientes.map(conCodigo),
		comprobantes: ultimos.map(conCodigo),
		pagos: pagos.map((p) => ({ ...p, codigo: formatearOrdenPago(p.numero) })),
		anticipos
	};
});
