import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { condicionPeriodo, direction, ordenSegun } from '#lib/server/listados.ts';
import { ORDEN_ORDENES_PAGO, TIPOS_MEDIO_PAGO } from './tipos';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	cheques,
	comprobantes_compra,
	contactos,
	cuentas_fondos,
	movimientos_fondos,
	orden_pago_imputaciones,
	orden_pago_medios,
	ordenes_pago,
	proveedores,
	regimenes_retencion,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { historialAuditoria, registrarAuditoria } from '#lib/server/auditoria.ts';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { MONEDAS, type Moneda } from '#lib/utils/moneda.ts';
import { fechaDesdeInput, formatearFecha } from '#lib/utils/fechas.ts';
import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
import { ZONA_HORARIA } from '#lib/modulos/reportes/periodos.ts';
import { imputadoComprobante } from './compras.server';
import { baseSinIva, calcularRetencionGanancias, type Regimen } from './retenciones';
import { cuentaActiva, describirCheque, registrarMovimientoTx } from './tesoreria.server';
import { getComprobantesPendientes, getCuentaProveedor } from './compras.remote';
import {
	getCuentas,
	getMovimientos,
	getResumenCheques,
	getUltimosMovimientos
} from './tesoreria.remote';
import {
	ETIQUETA_MEDIO_PAGO,
	esNotaCredito,
	formatearCertificado,
	formatearComprobante,
	formatearOrdenPago
} from './tipos';
import { ref } from './sql.server';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
const importe = v.pipe(v.number(), v.gtValue(0, 'Cada importe debe ser mayor a cero'));

const MedioSchema = v.variant('tipo', [
	v.object({
		tipo: v.picklist(['efectivo', 'transferencia']),
		importe,
		cuenta_id: v.number('Elegí de qué cuenta sale el dinero'),
		detalle: texto(120)
	}),
	v.object({ tipo: v.literal('cheque_tercero'), cheque_id: v.number() }),
	v.object({
		tipo: v.literal('cheque_propio'),
		importe,
		cuenta_id: v.number('Elegí la cuenta del cheque'),
		numero: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Indicá el número del cheque'),
			v.maxLength(30)
		),
		fecha_pago: fechaTexto,
		electronico: v.optional(v.boolean(), false)
	})
]);

async function chequePropioLibre(
	tx: Tx,
	cheque: { cuenta_id: number; numero: string; electronico: boolean },
	excluir?: number
) {
	const [repetido] = await tx
		.select({ proveedor: contactos.razon_social, orden: ordenes_pago.numero })
		.from(cheques)
		.leftJoin(ordenes_pago, eq(ordenes_pago.id, cheques.orden_pago_id))
		.leftJoin(proveedores, eq(proveedores.id, cheques.proveedor_id))
		.leftJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(
			and(
				eq(cheques.tipo, 'propio'),
				eq(cheques.cuenta_id, cheque.cuenta_id),
				eq(cheques.electronico, cheque.electronico),
				sql`ltrim(${cheques.numero}, '0') = ltrim(${cheque.numero}, '0')`,
				ne(cheques.estado, 'anulado'),
				excluir ? ne(cheques.id, excluir) : undefined
			)
		)
		.limit(1);
	if (!repetido) return;
	const donde = [repetido.orden && formatearOrdenPago(repetido.orden), repetido.proveedor]
		.filter(Boolean)
		.join(' · ');
	error(400, `El cheque N° ${cheque.numero} ya está usado${donde ? ` (${donde})` : ''}`);
}

const ImputacionSchema = v.object({ comprobante_id: v.number(), importe });

type Imputacion = v.InferOutput<typeof ImputacionSchema>;

const mesDe = (fecha: Date) =>
	sql`date_trunc('month', ${fecha}::timestamptz at time zone ${ZONA_HORARIA})`;

async function datosRetencion(
	tx: Tx | typeof db,
	proveedorId: number,
	fecha: Date,
	imputaciones: Imputacion[],
	excluirOrden?: number
) {
	const [proveedor] = await tx
		.select({
			condicion_iva: proveedores.condicion_iva,
			regimen: proveedores.regimen_ganancias,
			excluido: proveedores.excluido_ganancias
		})
		.from(proveedores)
		.where(eq(proveedores.id, proveedorId));
	if (!proveedor) error(404, 'Proveedor no encontrado');
	const comprobantes = imputaciones.length
		? await tx
				.select({
					id: comprobantes_compra.id,
					proveedor_id: comprobantes_compra.proveedor_id,
					tipo: comprobantes_compra.tipo,
					punto_venta: comprobantes_compra.punto_venta,
					numero: comprobantes_compra.numero,
					moneda: comprobantes_compra.moneda,
					total: comprobantes_compra.total,
					pagado_previo: comprobantes_compra.pagado_previo,
					neto_gravado: comprobantes_compra.neto_gravado,
					no_gravado: comprobantes_compra.no_gravado,
					exento: comprobantes_compra.exento,
					anulado: comprobantes_compra.anulado,
					regimen: comprobantes_compra.regimen_ganancias,
					imputado: imputadoComprobante
				})
				.from(comprobantes_compra)
				.where(
					inArray(
						comprobantes_compra.id,
						imputaciones.map((i) => i.comprobante_id)
					)
				)
		: [];
	const porId = new Map(comprobantes.map((c) => [c.id, c]));
	let base = 0;
	let neto = 0;
	for (const imputacion of imputaciones) {
		const comprobante = porId.get(imputacion.comprobante_id);
		if (!comprobante || comprobante.proveedor_id !== proveedorId) {
			error(400, 'Hay un comprobante que no es de este proveedor');
		}
		const signo = esNotaCredito(comprobante.tipo) ? -1 : 1;
		neto += signo * imputacion.importe;
		base += signo * imputacion.importe * baseSinIva(comprobante);
	}
	const codigo = comprobantes.find((c) => c.regimen)?.regimen ?? proveedor.regimen ?? null;
	const [regimen] = codigo
		? await tx
				.select()
				.from(regimenes_retencion)
				.where(and(eq(regimenes_retencion.codigo, codigo), eq(regimenes_retencion.activo, true)))
		: [];
	const filtroMes = and(
		eq(ordenes_pago.proveedor_id, proveedorId),
		eq(ordenes_pago.anulado, false),
		codigo ? eq(ordenes_pago.regimen_ganancias, codigo) : sql`false`,
		sql`date_trunc('month', ${ordenes_pago.fecha} at time zone ${ZONA_HORARIA}) = ${mesDe(fecha)}`,
		excluirOrden ? ne(ordenes_pago.id, excluirOrden) : undefined
	);
	const [[acumulado], [retenido]] = await Promise.all([
		tx
			.select({
				total: sql<number>`coalesce(sum(${ordenes_pago.base_ganancias}), 0)`.mapWith(Number)
			})
			.from(ordenes_pago)
			.where(filtroMes),
		tx
			.select({
				total: sql<number>`coalesce(sum(${orden_pago_medios.importe}), 0)`.mapWith(Number)
			})
			.from(orden_pago_medios)
			.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_medios.orden_pago_id))
			.where(and(filtroMes, eq(orden_pago_medios.tipo, 'retencion')))
	]);
	const resultado = calcularRetencionGanancias({
		regimen: (regimen as Regimen | undefined) ?? null,
		condicion: proveedor.condicion_iva,
		excluido: proveedor.excluido,
		base: redondearPrecio(base),
		acumuladoMes: acumulado.total,
		retenidoMes: retenido.total
	});
	return {
		...resultado,
		neto: redondearPrecio(neto),
		regimen: regimen ? { codigo: regimen.codigo, descripcion: regimen.descripcion } : null,
		acumulado: acumulado.total,
		retenido: retenido.total,
		comprobantes: porId
	};
}

const PreviewSchema = v.object({
	proveedor_id: v.number(),
	fecha: fechaTexto,
	imputaciones: v.array(ImputacionSchema)
});

export const calcularRetencion = query(PreviewSchema, async (data) => {
	await requirePermission('finanzas', 'view');
	const { comprobantes: _, ...resultado } = await datosRetencion(
		db,
		data.proveedor_id,
		fechaDesdeInput(data.fecha),
		data.imputaciones
	);
	return resultado;
});

const OrdenSchema = v.object({
	proveedor_id: v.number('Elegí el proveedor'),
	fecha: fechaTexto,
	moneda: v.picklist(MONEDAS),
	imputaciones: v.optional(v.array(ImputacionSchema), []),
	medios: v.optional(v.array(MedioSchema), []),
	retener: v.optional(v.boolean(), true),
	observaciones: texto(500)
});

export const crearOrdenPago = command(OrdenSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	const repetidos = new Set<number>();
	for (const i of data.imputaciones) {
		if (repetidos.has(i.comprobante_id)) error(400, 'Hay un comprobante imputado dos veces');
		repetidos.add(i.comprobante_id);
	}
	const resultado = await db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext('ordenes_pago'))`);
		const fecha = fechaDesdeInput(data.fecha);
		if (data.imputaciones.length) {
			await tx
				.select({ id: comprobantes_compra.id })
				.from(comprobantes_compra)
				.where(
					inArray(
						comprobantes_compra.id,
						data.imputaciones.map((i) => i.comprobante_id)
					)
				)
				.for('update');
		}
		const retencion = await datosRetencion(tx, data.proveedor_id, fecha, data.imputaciones);
		for (const imputacion of data.imputaciones) {
			const comprobante = retencion.comprobantes.get(imputacion.comprobante_id)!;
			if (comprobante.anulado) error(400, 'Hay un comprobante anulado');
			if (comprobante.moneda !== data.moneda) {
				error(400, 'Los comprobantes tienen que estar en la misma moneda que el pago');
			}
			const saldo = redondearPrecio(
				comprobante.total - comprobante.pagado_previo - comprobante.imputado
			);
			if (imputacion.importe > saldo + 0.01) {
				error(
					400,
					`${formatearComprobante(comprobante.tipo, comprobante.punto_venta, comprobante.numero)}: el saldo es ${formatearMoneda(saldo, data.moneda)}`
				);
			}
		}
		const retenido = data.retener && data.moneda === 'ARS' ? retencion.importe : 0;

		const chequesTerceros = data.medios.flatMap((m) =>
			m.tipo === 'cheque_tercero' ? [m.cheque_id] : []
		);
		const cartera = chequesTerceros.length
			? await tx
					.select()
					.from(cheques)
					.where(and(inArray(cheques.id, chequesTerceros), eq(cheques.tipo, 'tercero')))
					.for('update')
			: [];
		for (const cheque of cartera) {
			if (cheque.estado !== 'en_cartera')
				error(400, `${describirCheque(cheque)} ya no está en cartera`);
			if (cheque.moneda !== data.moneda) error(400, `${describirCheque(cheque)} es en otra moneda`);
		}
		if (cartera.length !== new Set(chequesTerceros).size) error(400, 'Hay un cheque que no existe');
		const importeMedio = (m: (typeof data.medios)[number]) =>
			m.tipo === 'cheque_tercero' ? cartera.find((c) => c.id === m.cheque_id)!.importe : m.importe;
		const pagado = redondearPrecio(data.medios.reduce((s, m) => s + importeMedio(m), 0));
		const total = redondearPrecio(pagado + retenido);
		if (total <= 0) error(400, 'Agregá cómo se paga');
		if (total + 0.01 < retencion.neto) {
			error(
				400,
				`Faltan ${formatearMoneda(retencion.neto - total, data.moneda)} para cubrir lo imputado`
			);
		}

		const [{ siguiente }] = await tx
			.select({
				siguiente: sql<number>`coalesce(max(${ordenes_pago.numero}), 0) + 1`.mapWith(Number)
			})
			.from(ordenes_pago);
		const [orden] = await tx
			.insert(ordenes_pago)
			.values({
				numero: siguiente,
				proveedor_id: data.proveedor_id,
				fecha,
				moneda: data.moneda,
				total,
				base_ganancias: data.moneda === 'ARS' ? retencion.base : 0,
				regimen_ganancias: retencion.regimen?.codigo ?? null,
				observaciones: data.observaciones || null,
				usuario_id: user.id
			})
			.returning();
		const [{ razon_social: proveedor }] = await tx
			.select({ razon_social: contactos.razon_social })
			.from(proveedores)
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(eq(proveedores.id, data.proveedor_id));
		const etiqueta = `${formatearOrdenPago(orden.numero)} · ${proveedor}`;
		const cuentas = new Set<number>();

		if (data.imputaciones.length) {
			await tx.insert(orden_pago_imputaciones).values(
				data.imputaciones.map((i) => ({
					orden_pago_id: orden.id,
					comprobante_id: i.comprobante_id,
					importe: redondearPrecio(i.importe)
				}))
			);
		}

		for (const medio of data.medios) {
			if (medio.tipo === 'cheque_tercero') {
				const cheque = cartera.find((c) => c.id === medio.cheque_id)!;
				await tx
					.update(cheques)
					.set({
						estado: 'endosado',
						fecha_estado: fecha,
						orden_pago_id: orden.id,
						proveedor_id: data.proveedor_id
					})
					.where(eq(cheques.id, cheque.id));
				await tx.insert(orden_pago_medios).values({
					orden_pago_id: orden.id,
					tipo: 'cheque_tercero',
					importe: cheque.importe,
					cheque_id: cheque.id,
					detalle: describirCheque(cheque)
				});
				continue;
			}
			if (medio.tipo === 'cheque_propio') {
				const cuenta = await cuentaActiva(tx, medio.cuenta_id, {
					moneda: data.moneda,
					tipo: 'banco'
				});
				cuentas.add(cuenta.id);
				const fechaPago = fechaDesdeInput(medio.fecha_pago);
				await chequePropioLibre(tx, { ...medio, cuenta_id: cuenta.id });
				const [cheque] = await tx
					.insert(cheques)
					.values({
						tipo: 'propio',
						electronico: medio.electronico,
						banco: cuenta.banco || cuenta.nombre,
						numero: medio.numero,
						librador: user.username,
						fecha_emision: fecha,
						fecha_pago: fechaPago,
						importe: redondearPrecio(medio.importe),
						moneda: data.moneda,
						estado: 'emitido',
						fecha_estado: fecha,
						orden_pago_id: orden.id,
						proveedor_id: data.proveedor_id,
						cuenta_id: cuenta.id
					})
					.returning();
				await tx.insert(orden_pago_medios).values({
					orden_pago_id: orden.id,
					tipo: 'cheque_propio',
					importe: cheque.importe,
					cuenta_id: cuenta.id,
					cheque_id: cheque.id,
					detalle: describirCheque(cheque)
				});
				await registrarMovimientoTx(tx, {
					cuenta,
					fecha: fechaPago,
					importe: -cheque.importe,
					tipo: 'pago',
					descripcion: `${describirCheque(cheque)} · ${etiqueta}`,
					usuarioId: user.id,
					chequeId: cheque.id,
					ordenPagoId: orden.id
				});
				continue;
			}
			const cuenta = await cuentaActiva(tx, medio.cuenta_id, { moneda: data.moneda });
			cuentas.add(cuenta.id);
			await tx.insert(orden_pago_medios).values({
				orden_pago_id: orden.id,
				tipo: medio.tipo,
				importe: redondearPrecio(medio.importe),
				cuenta_id: cuenta.id,
				detalle: medio.detalle || null
			});
			await registrarMovimientoTx(tx, {
				cuenta,
				fecha,
				importe: -redondearPrecio(medio.importe),
				tipo: 'pago',
				descripcion: `${ETIQUETA_MEDIO_PAGO[medio.tipo]} · ${etiqueta}`,
				usuarioId: user.id,
				ordenPagoId: orden.id
			});
		}

		if (retenido > 0) {
			await tx.execute(sql`select pg_advisory_xact_lock(hashtext('certificados_retencion'))`);
			const [{ certificado }] = await tx
				.select({
					certificado: sql<number>`coalesce(max(${orden_pago_medios.certificado}), 0) + 1`.mapWith(
						Number
					)
				})
				.from(orden_pago_medios);
			await tx.insert(orden_pago_medios).values({
				orden_pago_id: orden.id,
				tipo: 'retencion',
				importe: retenido,
				regimen: retencion.regimen?.codigo ?? null,
				base_imponible: retencion.base,
				certificado,
				detalle: retencion.regimen?.descripcion ?? null
			});
		}
		return { id: orden.id, cuentas: [...cuentas] };
	});
	await refrescarPagos(data.proveedor_id, resultado.cuentas);
	return { id: resultado.id };
});

const AnularSchema = v.object({
	orden_id: v.number(),
	motivo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el motivo'), v.maxLength(200))
});

export const anularOrdenPago = command(AnularSchema, async (data) => {
	await requirePermission('finanzas', 'delete');
	const resultado = await db.transaction(async (tx) => {
		const [orden] = await tx
			.select()
			.from(ordenes_pago)
			.where(eq(ordenes_pago.id, data.orden_id))
			.for('update');
		if (!orden) error(404, 'Orden de pago no encontrada');
		if (orden.anulado) error(400, 'La orden ya está anulada');
		const movimientos = await tx
			.select({
				id: movimientos_fondos.id,
				cuenta_id: movimientos_fondos.cuenta_id,
				conciliado: movimientos_fondos.conciliado,
				tipo_cuenta: cuentas_fondos.tipo
			})
			.from(movimientos_fondos)
			.innerJoin(cuentas_fondos, eq(cuentas_fondos.id, movimientos_fondos.cuenta_id))
			.where(eq(movimientos_fondos.orden_pago_id, orden.id));
		if (movimientos.some((m) => m.conciliado && m.tipo_cuenta === 'banco')) {
			error(400, 'Hay movimientos ya conciliados en el banco: desconciliálos primero');
		}
		await tx.delete(movimientos_fondos).where(eq(movimientos_fondos.orden_pago_id, orden.id));
		await tx
			.update(cheques)
			.set({
				estado: 'en_cartera',
				orden_pago_id: null,
				proveedor_id: null,
				fecha_estado: new Date()
			})
			.where(and(eq(cheques.orden_pago_id, orden.id), eq(cheques.tipo, 'tercero')));
		await tx
			.update(cheques)
			.set({ estado: 'anulado', fecha_estado: new Date() })
			.where(
				and(
					eq(cheques.orden_pago_id, orden.id),
					eq(cheques.tipo, 'propio'),
					ne(cheques.estado, 'caducado')
				)
			);
		await tx
			.update(ordenes_pago)
			.set({ anulado: true, motivo_anulacion: data.motivo })
			.where(eq(ordenes_pago.id, orden.id));
		return {
			proveedor: orden.proveedor_id,
			cuentas: [...new Set(movimientos.map((m) => m.cuenta_id))]
		};
	});
	await refrescarPagos(resultado.proveedor, resultado.cuentas);
	await getOrdenPago(data.orden_id).refresh();
});

const OrdenesSchema = v.object({
	busqueda: texto(80),
	medios: v.optional(v.array(v.picklist(TIPOS_MEDIO_PAGO))),
	sort: v.optional(v.picklist(ORDEN_ORDENES_PAGO)),
	monedas: v.optional(v.array(v.picklist(MONEDAS))),
	fecha: v.optional(v.string()),
	direction,
	exportar: v.optional(v.boolean()),
	pagina: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
});

async function chequePropioEmitido(tx: Tx, id: number) {
	const [cheque] = await tx.select().from(cheques).where(eq(cheques.id, id)).for('update');
	if (!cheque || cheque.tipo !== 'propio') error(404, 'Cheque no encontrado');
	if (cheque.estado !== 'emitido' || !cheque.cuenta_id) {
		error(400, 'Solo se modifican cheques emitidos que todavía no se debitaron');
	}
	const movimientos = await tx
		.select()
		.from(movimientos_fondos)
		.where(eq(movimientos_fondos.cheque_id, cheque.id));
	if (movimientos.some((m) => m.conciliado)) {
		error(400, 'El cheque ya está conciliado en el banco: desconciliálo primero');
	}
	return { ...cheque, cuenta_id: cheque.cuenta_id, movimientos };
}

const DatosChequeSchema = v.object({
	cheque_id: v.number(),
	numero: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el número del cheque'), v.maxLength(30)),
	fecha_pago: fechaTexto,
	electronico: v.boolean()
});

async function refrescarCheque(cheque: {
	orden_pago_id: number | null;
	proveedor_id: number | null;
	cuenta_id: number;
}) {
	await Promise.all([
		refrescarPagos(cheque.proveedor_id, [cheque.cuenta_id]),
		getChequesPropios('pendientes').refresh(),
		getChequesPropios('todos').refresh(),
		cheque.orden_pago_id ? getOrdenPago(cheque.orden_pago_id).refresh() : undefined
	]);
}

const textoCheque = (cheque: { numero: string; fecha_pago: Date }) =>
	`N° ${cheque.numero} al ${formatearFecha(cheque.fecha_pago)}`;

export const corregirChequePropio = command(DatosChequeSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const cheque = await db.transaction(async (tx) => {
		const actual = await chequePropioEmitido(tx, data.cheque_id);
		await chequePropioLibre(tx, { ...data, cuenta_id: actual.cuenta_id }, actual.id);
		const fechaPago = fechaDesdeInput(data.fecha_pago);
		const [nuevo] = await tx
			.update(cheques)
			.set({ numero: data.numero, electronico: data.electronico, fecha_pago: fechaPago })
			.where(eq(cheques.id, actual.id))
			.returning();
		const antes = describirCheque(actual);
		const despues = describirCheque(nuevo);
		await tx
			.update(orden_pago_medios)
			.set({ detalle: despues })
			.where(eq(orden_pago_medios.cheque_id, actual.id));
		for (const movimiento of actual.movimientos) {
			await tx
				.update(movimientos_fondos)
				.set({
					fecha: fechaPago,
					descripcion: movimiento.descripcion?.replace(antes, despues) ?? despues
				})
				.where(eq(movimientos_fondos.id, movimiento.id));
		}
		if (actual.orden_pago_id) {
			await registrarAuditoria(tx, {
				entidad: 'orden_pago',
				entidadId: actual.orden_pago_id,
				usuarioId: user.id,
				accion: 'cheque',
				detalle: `${textoCheque(actual)} → ${textoCheque(nuevo)}`
			});
		}
		return actual;
	});
	await refrescarCheque(cheque);
});

export const reponerCheque = command(DatosChequeSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const cheque = await db.transaction(async (tx) => {
		const actual = await chequePropioEmitido(tx, data.cheque_id);
		await chequePropioLibre(tx, { ...data, cuenta_id: actual.cuenta_id });
		const cuenta = await cuentaActiva(tx, actual.cuenta_id, {
			moneda: actual.moneda,
			tipo: 'banco'
		});
		const ahora = new Date();
		const fechaPago = fechaDesdeInput(data.fecha_pago);
		await tx
			.update(cheques)
			.set({ estado: 'caducado', fecha_estado: ahora })
			.where(eq(cheques.id, actual.id));
		const [nuevo] = await tx
			.insert(cheques)
			.values({
				tipo: 'propio',
				electronico: data.electronico,
				banco: actual.banco,
				numero: data.numero,
				librador: actual.librador,
				fecha_emision: ahora,
				fecha_pago: fechaPago,
				importe: actual.importe,
				moneda: actual.moneda,
				estado: 'emitido',
				fecha_estado: ahora,
				orden_pago_id: actual.orden_pago_id,
				proveedor_id: actual.proveedor_id,
				cuenta_id: cuenta.id,
				reemplaza_a_id: actual.id
			})
			.returning();
		const antes = describirCheque(actual);
		const despues = describirCheque(nuevo);
		await tx
			.update(orden_pago_medios)
			.set({ cheque_id: nuevo.id, detalle: despues })
			.where(eq(orden_pago_medios.cheque_id, actual.id));
		const anterior = actual.movimientos[0];
		await tx.delete(movimientos_fondos).where(eq(movimientos_fondos.cheque_id, actual.id));
		await registrarMovimientoTx(tx, {
			cuenta,
			fecha: fechaPago,
			importe: -nuevo.importe,
			tipo: 'pago',
			descripcion: anterior?.descripcion?.replace(antes, despues) ?? despues,
			usuarioId: user.id,
			chequeId: nuevo.id,
			ordenPagoId: actual.orden_pago_id ?? undefined
		});
		if (actual.orden_pago_id) {
			await registrarAuditoria(tx, {
				entidad: 'orden_pago',
				entidadId: actual.orden_pago_id,
				usuarioId: user.id,
				accion: 'cheque',
				detalle: `${textoCheque(actual)} caducado, repuesto por ${textoCheque(nuevo)}`
			});
		}
		return actual;
	});
	await refrescarCheque(cheque);
});

export const getOrdenesPago = query(OrdenesSchema, async (filtros) => {
	const { busqueda, pagina } = filtros;
	await requirePermission('finanzas', 'view');
	const limite = filtros.exportar ? 20000 : 50;
	const numero = Number(busqueda.replace(/\D/g, ''));
	const condicion = and(
		busqueda
			? sql`(${contactos.razon_social} ilike ${`%${busqueda}%`}${numero ? sql` or ${ordenes_pago.numero} = ${numero}` : sql``})`
			: undefined,
		filtros.monedas?.length ? inArray(ordenes_pago.moneda, filtros.monedas) : undefined,
		filtros.medios?.length
			? sql`exists (select 1 from ${orden_pago_medios} where ${orden_pago_medios.orden_pago_id} = ${ordenes_pago.id} and ${inArray(orden_pago_medios.tipo, filtros.medios)})`
			: undefined,
		condicionPeriodo(ordenes_pago.fecha, filtros.fecha)
	);
	const columnasOrden = {
		numero: [ordenes_pago.numero],
		fecha: [ordenes_pago.fecha],
		proveedor: [sql`lower(${contactos.razon_social})`],
		total: [ordenes_pago.total]
	};
	const [filas, totales] = await Promise.all([
		db
			.select({
				id: ordenes_pago.id,
				numero: ordenes_pago.numero,
				fecha: ordenes_pago.fecha,
				moneda: ordenes_pago.moneda,
				total: ordenes_pago.total,
				anulado: ordenes_pago.anulado,
				proveedor_id: ordenes_pago.proveedor_id,
				proveedor: contactos.razon_social,
				retenido:
					sql<number>`coalesce((select sum(${ref(orden_pago_medios.importe)}) from ${orden_pago_medios} where ${ref(orden_pago_medios.orden_pago_id)} = ${ref(ordenes_pago.id)} and ${ref(orden_pago_medios.tipo)} = 'retencion'), 0)`.mapWith(
						Number
					),
				medios: sql<
					string[]
				>`coalesce((select array_agg(distinct ${ref(orden_pago_medios.tipo)}) from ${orden_pago_medios} where ${ref(orden_pago_medios.orden_pago_id)} = ${ref(ordenes_pago.id)}), '{}')`
			})
			.from(ordenes_pago)
			.innerJoin(proveedores, eq(proveedores.id, ordenes_pago.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(condicion)
			.orderBy(
				...(ordenSegun(columnasOrden, filtros.sort, filtros.direction) ?? []),
				desc(ordenes_pago.numero)
			)
			.limit(limite)
			.offset((pagina - 1) * limite),
		db
			.select({
				moneda: ordenes_pago.moneda,
				cantidad: sql<number>`count(*)`.mapWith(Number),
				importe:
					sql<number>`coalesce(sum(${ordenes_pago.total}) filter (where not ${ordenes_pago.anulado}), 0)`.mapWith(
						Number
					)
			})
			.from(ordenes_pago)
			.innerJoin(proveedores, eq(proveedores.id, ordenes_pago.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(condicion)
			.groupBy(ordenes_pago.moneda)
			.orderBy(ordenes_pago.moneda)
	]);
	const total = totales.reduce((suma, fila) => suma + fila.cantidad, 0);
	return {
		data: filas.map((f) => ({ ...f, codigo: formatearOrdenPago(f.numero) })),
		total,
		totales,
		paginas: Math.max(1, Math.ceil(total / limite)),
		pagina
	};
});

export const getOrdenPago = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [orden] = await db
		.select({
			id: ordenes_pago.id,
			numero: ordenes_pago.numero,
			fecha: ordenes_pago.fecha,
			moneda: ordenes_pago.moneda,
			total: ordenes_pago.total,
			base_ganancias: ordenes_pago.base_ganancias,
			regimen_ganancias: ordenes_pago.regimen_ganancias,
			observaciones: ordenes_pago.observaciones,
			anulado: ordenes_pago.anulado,
			motivo_anulacion: ordenes_pago.motivo_anulacion,
			proveedor_id: ordenes_pago.proveedor_id,
			proveedor: contactos.razon_social,
			cuit: contactos.cuit,
			calle: contactos.calle,
			numero_calle: contactos.numero,
			ciudad: contactos.ciudad,
			provincia: contactos.provincia,
			condicion_iva: proveedores.condicion_iva,
			usuario: usuarios.username
		})
		.from(ordenes_pago)
		.innerJoin(proveedores, eq(proveedores.id, ordenes_pago.proveedor_id))
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.leftJoin(usuarios, eq(usuarios.id, ordenes_pago.usuario_id))
		.where(eq(ordenes_pago.id, id));
	if (!orden) error(404, 'Orden de pago no encontrada');
	const [medios, imputaciones] = await Promise.all([
		db
			.select({
				id: orden_pago_medios.id,
				tipo: orden_pago_medios.tipo,
				importe: orden_pago_medios.importe,
				detalle: orden_pago_medios.detalle,
				regimen: orden_pago_medios.regimen,
				base_imponible: orden_pago_medios.base_imponible,
				certificado: orden_pago_medios.certificado,
				cuenta: cuentas_fondos.nombre,
				cheque: {
					id: cheques.id,
					numero: cheques.numero,
					banco: cheques.banco,
					fecha_pago: cheques.fecha_pago,
					estado: cheques.estado,
					electronico: cheques.electronico
				}
			})
			.from(orden_pago_medios)
			.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, orden_pago_medios.cuenta_id))
			.leftJoin(cheques, eq(cheques.id, orden_pago_medios.cheque_id))
			.where(eq(orden_pago_medios.orden_pago_id, id))
			.orderBy(orden_pago_medios.id),
		db
			.select({
				id: orden_pago_imputaciones.id,
				importe: orden_pago_imputaciones.importe,
				comprobante_id: comprobantes_compra.id,
				tipo: comprobantes_compra.tipo,
				punto_venta: comprobantes_compra.punto_venta,
				numero: comprobantes_compra.numero,
				fecha: comprobantes_compra.fecha,
				total: comprobantes_compra.total
			})
			.from(orden_pago_imputaciones)
			.innerJoin(
				comprobantes_compra,
				eq(comprobantes_compra.id, orden_pago_imputaciones.comprobante_id)
			)
			.where(eq(orden_pago_imputaciones.orden_pago_id, id))
			.orderBy(asc(comprobantes_compra.fecha))
	]);
	const neto = redondearPrecio(
		imputaciones.reduce((s, i) => s + (esNotaCredito(i.tipo) ? -i.importe : i.importe), 0)
	);
	const empresa = await obtenerEmpresa();
	return {
		...orden,
		historial: await historialAuditoria('orden_pago', [id]),
		empresa: empresa
			? { razon_social: empresa.razon_social, cuit: empresa.cuit, direccion: empresa.direccion }
			: null,
		codigo: formatearOrdenPago(orden.numero),
		medios: medios.map((m) => ({
			...m,
			codigo_certificado: m.certificado ? formatearCertificado(m.certificado) : null
		})),
		imputaciones: imputaciones.map((i) => ({
			...i,
			codigo: formatearComprobante(i.tipo, i.punto_venta, i.numero),
			credito: esNotaCredito(i.tipo)
		})),
		neto,
		a_cuenta: orden.anulado ? 0 : redondearPrecio(orden.total - neto)
	};
});

export const getChequesEnCartera = query(v.picklist(MONEDAS), async (moneda: Moneda) => {
	await requirePermission('finanzas', 'view');
	return db
		.select({
			id: cheques.id,
			banco: cheques.banco,
			numero: cheques.numero,
			electronico: cheques.electronico,
			fecha_pago: cheques.fecha_pago,
			importe: cheques.importe,
			librador: cheques.librador,
			cliente: contactos.razon_social
		})
		.from(cheques)
		.leftJoin(contactos, eq(contactos.id, cheques.contacto_id))
		.where(
			and(eq(cheques.tipo, 'tercero'), eq(cheques.estado, 'en_cartera'), eq(cheques.moneda, moneda))
		)
		.orderBy(asc(cheques.fecha_pago));
});

export const getChequesPropios = query(
	v.optional(v.picklist(['pendientes', 'todos']), 'pendientes'),
	async (vista) => {
		await requirePermission('finanzas', 'view');
		return db
			.select({
				id: cheques.id,
				banco: cheques.banco,
				numero: cheques.numero,
				electronico: cheques.electronico,
				fecha_emision: cheques.fecha_emision,
				fecha_pago: cheques.fecha_pago,
				importe: cheques.importe,
				moneda: cheques.moneda,
				estado: cheques.estado,
				cuenta: cuentas_fondos.nombre,
				cuenta_id: cheques.cuenta_id,
				orden_pago_id: cheques.orden_pago_id,
				orden_numero: ordenes_pago.numero,
				proveedor: contactos.razon_social
			})
			.from(cheques)
			.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, cheques.cuenta_id))
			.leftJoin(ordenes_pago, eq(ordenes_pago.id, cheques.orden_pago_id))
			.leftJoin(proveedores, eq(proveedores.id, cheques.proveedor_id))
			.leftJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(
				and(
					eq(cheques.tipo, 'propio'),
					vista === 'pendientes' ? eq(cheques.estado, 'emitido') : undefined
				)
			)
			.orderBy(asc(cheques.fecha_pago))
			.limit(300);
	}
);

async function refrescarPagos(proveedorId: number | null, cuentaIds: number[]) {
	await Promise.all([
		getCuentas().refresh(),
		getUltimosMovimientos().refresh(),
		getResumenCheques().refresh(),
		getChequesPropios('pendientes').refresh(),
		...(proveedorId
			? [
					getComprobantesPendientes(proveedorId).refresh(),
					getCuentaProveedor(proveedorId).refresh()
				]
			: []),
		...[...new Set(cuentaIds)].map((cuenta_id) => getMovimientos({ cuenta_id }).refresh())
	]);
}
