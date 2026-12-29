import { error } from '@sveltejs/kit';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { db, Tx } from '#lib/server/db/index.ts';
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
	regimenes_retencion
} from '#lib/server/db/schema/index.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { fechaDesdeInput, formatearFecha } from '#lib/utils/fechas.ts';
import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
import { ZONA_HORARIA } from '#lib/modulos/reportes/periodos.ts';
import { chequePropioLibre } from './chequeras.server';
import { imputadoComprobante } from './compras.server';
import { baseSinIva, calcularRetencionGanancias, type Regimen } from './retenciones';
import {
	chequesEnCarteraTx,
	cuentaActiva,
	describirCheque,
	registrarMovimientoTx
} from './tesoreria.server';
import {
	ETIQUETA_MEDIO_PAGO,
	esNotaCredito,
	formatearComprobante,
	formatearOrdenPago
} from './tipos';
import type {
	DatosAnulacionOrden,
	DatosChequePropio,
	DatosOrdenPago,
	Imputacion
} from './pagos.schema';

const mesDe = (fecha: Date) =>
	sql`date_trunc('month', ${fecha}::timestamptz at time zone ${ZONA_HORARIA})`;

export async function datosRetencion(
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

type Usuario = { id: number; username: string };

export async function crearOrdenPagoTx(tx: Tx, data: DatosOrdenPago, user: Usuario) {
	const repetidos = new Set<number>();
	for (const i of data.imputaciones) {
		if (repetidos.has(i.comprobante_id)) error(400, 'Hay un comprobante imputado dos veces');
		repetidos.add(i.comprobante_id);
	}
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
	const cartera = await chequesEnCarteraTx(tx, chequesTerceros, data.moneda);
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
}

export async function anularOrdenPagoTx(tx: Tx, data: DatosAnulacionOrden) {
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
	if (movimientos.some((m) => m.conciliado && m.tipo_cuenta !== 'caja')) {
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
}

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

const textoCheque = (cheque: { numero: string; fecha_pago: Date }) =>
	`N° ${cheque.numero} al ${formatearFecha(cheque.fecha_pago)}`;

export async function corregirChequePropioTx(tx: Tx, data: DatosChequePropio, user: Usuario) {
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
}

export async function reponerChequeTx(tx: Tx, data: DatosChequePropio, user: Usuario) {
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
			observaciones: actual.observaciones,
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
		tipo: anterior?.tipo ?? 'pago',
		descripcion: anterior?.descripcion?.replace(antes, despues) ?? despues,
		usuarioId: user.id,
		chequeId: nuevo.id,
		cuentaContableId: anterior?.cuenta_contable_id ?? undefined,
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
}
