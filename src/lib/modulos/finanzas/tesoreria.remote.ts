import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import {
	cheques,
	contactos,
	cuentas_fondos,
	movimientos_fondos,
	recibos
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import {
	SALDO_INICIAL,
	chequeBloqueado,
	cuentaActiva,
	describirCheque,
	fechaSaldoInicial,
	pendientesConciliar,
	registrarMovimientoTx,
	saldoConciliado,
	saldoCuenta,
	saldoHoy,
	saldoInicial
} from './tesoreria.server';
import { ESTADOS_CHEQUE, MOVIMIENTOS_MANUALES, TIPOS_CUENTA, formatearRecibo } from './tipos';
import { chequePropioLibre } from './chequeras.server';
import { getChequeras } from './chequeras.remote';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
const importePositivo = v.pipe(v.number(), v.gtValue(0, 'El importe debe ser mayor a cero'));

export const getCuentas = query(async () => {
	await requirePermission('finanzas', 'view');
	return db
		.select({
			id: cuentas_fondos.id,
			nombre: cuentas_fondos.nombre,
			tipo: cuentas_fondos.tipo,
			moneda: cuentas_fondos.moneda,
			banco: cuentas_fondos.banco,
			numero: cuentas_fondos.numero,
			cbu: cuentas_fondos.cbu,
			alias: cuentas_fondos.alias,
			activa: cuentas_fondos.activa,
			saldo: saldoCuenta,
			saldo_hoy: saldoHoy,
			saldo_conciliado: saldoConciliado,
			pendientes: pendientesConciliar,
			saldo_inicial: saldoInicial,
			fecha_saldo: fechaSaldoInicial
		})
		.from(cuentas_fondos)
		.leftJoin(movimientos_fondos, eq(movimientos_fondos.cuenta_id, cuentas_fondos.id))
		.groupBy(cuentas_fondos.id)
		.orderBy(desc(cuentas_fondos.activa), asc(cuentas_fondos.tipo), asc(cuentas_fondos.nombre));
});

const CuentaSchema = v.object({
	id: v.optional(v.number()),
	nombre: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá un nombre'), v.maxLength(80)),
	tipo: v.picklist(TIPOS_CUENTA),
	moneda: v.picklist(MONEDAS),
	banco: texto(80),
	numero: texto(40),
	cbu: texto(30),
	alias: texto(40),
	activa: v.optional(v.boolean(), true),
	saldo_inicial: v.optional(v.number(), 0),
	fecha_saldo: v.optional(fechaTexto)
});

export const guardarCuenta = command(CuentaSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const valores = {
		nombre: data.nombre,
		tipo: data.tipo,
		moneda: data.moneda,
		banco: data.tipo === 'banco' ? data.banco || null : null,
		numero: data.tipo === 'banco' ? data.numero || null : null,
		cbu: data.tipo === 'banco' ? data.cbu || null : null,
		alias: data.tipo === 'banco' ? data.alias || null : null,
		activa: data.activa
	};
	await db.transaction(async (tx) => {
		const repetida = await tx
			.select({ id: cuentas_fondos.id })
			.from(cuentas_fondos)
			.where(
				and(
					eq(cuentas_fondos.nombre, data.nombre),
					data.id ? ne(cuentas_fondos.id, data.id) : undefined
				)
			);
		if (repetida.length) error(400, 'Ya existe una cuenta con ese nombre');
		if (data.id) {
			const [actual] = await tx
				.select({ moneda: cuentas_fondos.moneda, tipo: cuentas_fondos.tipo, saldo: saldoCuenta })
				.from(cuentas_fondos)
				.leftJoin(movimientos_fondos, eq(movimientos_fondos.cuenta_id, cuentas_fondos.id))
				.where(eq(cuentas_fondos.id, data.id))
				.groupBy(cuentas_fondos.id);
			if (!actual) error(404, 'Cuenta no encontrada');
			const [{ movimientos }] = await tx
				.select({ movimientos: sql<number>`count(*)`.mapWith(Number) })
				.from(movimientos_fondos)
				.where(eq(movimientos_fondos.cuenta_id, data.id));
			if (movimientos && (actual.moneda !== data.moneda || actual.tipo !== data.tipo)) {
				error(400, 'No se puede cambiar el tipo ni la moneda de una cuenta con movimientos');
			}
			await tx.update(cuentas_fondos).set(valores).where(eq(cuentas_fondos.id, data.id));
			await tx
				.delete(movimientos_fondos)
				.where(
					and(
						eq(movimientos_fondos.cuenta_id, data.id),
						eq(movimientos_fondos.tipo, 'ajuste'),
						eq(movimientos_fondos.descripcion, SALDO_INICIAL)
					)
				);
		}
		const cuenta = data.id
			? { id: data.id, tipo: data.tipo }
			: (await tx.insert(cuentas_fondos).values(valores).returning())[0];
		if (data.saldo_inicial) {
			await registrarMovimientoTx(tx, {
				cuenta,
				fecha: data.fecha_saldo ? fechaDesdeInput(data.fecha_saldo) : new Date(),
				importe: redondearPrecio(data.saldo_inicial),
				tipo: 'ajuste',
				descripcion: SALDO_INICIAL,
				usuarioId: user.id,
				conciliado: true
			});
		}
	});
	await refrescarTesoreria(...(data.id ? [data.id] : []));
});

export const getMovimientos = query(v.object({ cuenta_id: v.number() }), async ({ cuenta_id }) => {
	await requirePermission('finanzas', 'view');
	const [cuenta] = await db
		.select({
			id: cuentas_fondos.id,
			nombre: cuentas_fondos.nombre,
			tipo: cuentas_fondos.tipo,
			moneda: cuentas_fondos.moneda,
			banco: cuentas_fondos.banco,
			numero: cuentas_fondos.numero,
			cbu: cuentas_fondos.cbu,
			alias: cuentas_fondos.alias,
			activa: cuentas_fondos.activa,
			saldo: saldoCuenta,
			saldo_hoy: saldoHoy,
			saldo_conciliado: saldoConciliado,
			pendientes: pendientesConciliar,
			saldo_inicial: saldoInicial,
			fecha_saldo: fechaSaldoInicial
		})
		.from(cuentas_fondos)
		.leftJoin(movimientos_fondos, eq(movimientos_fondos.cuenta_id, cuentas_fondos.id))
		.where(eq(cuentas_fondos.id, cuenta_id))
		.groupBy(cuentas_fondos.id);
	if (!cuenta) error(404, 'Cuenta no encontrada');

	const saldoAcumulado =
		sql<number>`sum(${movimientos_fondos.importe}) over (order by ${movimientos_fondos.fecha}, ${movimientos_fondos.id})`.mapWith(
			Number
		);
	const movimientos = await db
		.select({
			id: movimientos_fondos.id,
			fecha: movimientos_fondos.fecha,
			importe: movimientos_fondos.importe,
			tipo: movimientos_fondos.tipo,
			descripcion: movimientos_fondos.descripcion,
			conciliado: movimientos_fondos.conciliado,
			fecha_conciliacion: movimientos_fondos.fecha_conciliacion,
			recibo_id: movimientos_fondos.recibo_id,
			recibo_numero: recibos.numero,
			cliente: contactos.razon_social,
			cheque_id: movimientos_fondos.cheque_id,
			contrapartida_id: movimientos_fondos.contrapartida_id,
			saldo: saldoAcumulado
		})
		.from(movimientos_fondos)
		.leftJoin(recibos, eq(recibos.id, movimientos_fondos.recibo_id))
		.leftJoin(contactos, eq(contactos.id, recibos.contacto_id))
		.where(eq(movimientos_fondos.cuenta_id, cuenta_id))
		.orderBy(desc(movimientos_fondos.fecha), desc(movimientos_fondos.id))
		.limit(1000);

	return {
		cuenta,
		movimientos: movimientos.map((fila) => ({
			...fila,
			recibo: fila.recibo_numero ? formatearRecibo(fila.recibo_numero) : null
		}))
	};
});

const MovimientoManualSchema = v.object({
	cuenta_id: v.number(),
	tipo: v.picklist(MOVIMIENTOS_MANUALES),
	sentido: v.optional(v.picklist(['entrada', 'salida']), 'salida'),
	fecha: fechaTexto,
	importe: importePositivo,
	descripcion: v.pipe(v.string(), v.trim(), v.nonEmpty('Agregá una descripción'), v.maxLength(200)),
	cheque: v.optional(
		v.object({
			numero: v.pipe(
				v.string(),
				v.trim(),
				v.nonEmpty('Indicá el número del cheque'),
				v.maxLength(30)
			),
			fecha_pago: fechaTexto,
			electronico: v.optional(v.boolean(), false)
		})
	)
});

export const registrarMovimiento = command(MovimientoManualSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	const entrada = data.tipo === 'ingreso' || (data.tipo === 'ajuste' && data.sentido === 'entrada');
	await db.transaction(async (tx) => {
		if (data.cheque) {
			if (data.tipo !== 'egreso') error(400, 'Solo un egreso se puede pagar con cheque propio');
			const cuenta = await cuentaActiva(tx, data.cuenta_id, { tipo: 'banco' });
			await chequePropioLibre(tx, { ...data.cheque, cuenta_id: cuenta.id });
			const emision = fechaDesdeInput(data.fecha);
			const fechaPago = fechaDesdeInput(data.cheque.fecha_pago);
			const [cheque] = await tx
				.insert(cheques)
				.values({
					tipo: 'propio',
					electronico: data.cheque.electronico,
					banco: cuenta.banco || cuenta.nombre,
					numero: data.cheque.numero,
					librador: user.username,
					fecha_emision: emision,
					fecha_pago: fechaPago,
					importe: redondearPrecio(data.importe),
					moneda: cuenta.moneda,
					estado: 'emitido',
					fecha_estado: emision,
					cuenta_id: cuenta.id,
					observaciones: data.descripcion
				})
				.returning();
			await registrarMovimientoTx(tx, {
				cuenta,
				fecha: fechaPago,
				importe: -cheque.importe,
				tipo: 'egreso',
				descripcion: `${describirCheque(cheque)} · ${data.descripcion}`,
				usuarioId: user.id,
				chequeId: cheque.id
			});
			return;
		}
		const cuenta = await cuentaActiva(tx, data.cuenta_id);
		await registrarMovimientoTx(tx, {
			cuenta,
			fecha: fechaDesdeInput(data.fecha),
			importe: redondearPrecio(entrada ? data.importe : -data.importe),
			tipo: data.tipo,
			descripcion: data.descripcion,
			usuarioId: user.id
		});
	});
	await refrescarTesoreria(data.cuenta_id);
	if (data.cheque) {
		await Promise.all([getResumenCheques().refresh(), getChequeras(data.cuenta_id).refresh()]);
	}
});

const TransferenciaSchema = v.object({
	origen_id: v.number(),
	destino_id: v.number(),
	fecha: fechaTexto,
	importe: importePositivo,
	importe_destino: v.optional(importePositivo),
	descripcion: texto(200)
});

export const transferirEntreCuentas = command(TransferenciaSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	if (data.origen_id === data.destino_id) error(400, 'Elegí dos cuentas distintas');
	await db.transaction(async (tx) => {
		const origen = await cuentaActiva(tx, data.origen_id);
		const destino = await cuentaActiva(tx, data.destino_id);
		const importeDestino = origen.moneda === destino.moneda ? data.importe : data.importe_destino;
		if (!importeDestino) error(400, 'Indicá cuánto ingresa en la cuenta destino');
		const fecha = fechaDesdeInput(data.fecha);
		const detalle = data.descripcion ? ` · ${data.descripcion}` : '';
		const salida = await registrarMovimientoTx(tx, {
			cuenta: origen,
			fecha,
			importe: -redondearPrecio(data.importe),
			tipo: 'transferencia',
			descripcion: `A ${destino.nombre}${detalle}`,
			usuarioId: user.id
		});
		const entrada = await registrarMovimientoTx(tx, {
			cuenta: destino,
			fecha,
			importe: redondearPrecio(importeDestino),
			tipo: 'transferencia',
			descripcion: `Desde ${origen.nombre}${detalle}`,
			usuarioId: user.id,
			contrapartidaId: salida
		});
		await tx
			.update(movimientos_fondos)
			.set({ contrapartida_id: entrada })
			.where(eq(movimientos_fondos.id, salida));
	});
	await refrescarTesoreria(data.origen_id, data.destino_id);
});

export const eliminarMovimiento = command(v.number(), async (id) => {
	await requirePermission('finanzas', 'delete');
	const cuentas = await db.transaction(async (tx) => {
		const [movimiento] = await tx
			.select()
			.from(movimientos_fondos)
			.where(eq(movimientos_fondos.id, id))
			.for('update');
		if (!movimiento) error(404, 'Movimiento no encontrado');
		const chequeSuelto = !!movimiento.cheque_id && movimiento.tipo === 'egreso';
		if (
			movimiento.recibo_id ||
			movimiento.orden_pago_id ||
			(movimiento.cheque_id && !chequeSuelto)
		) {
			error(400, 'Este movimiento viene de un recibo, un pago o un cheque: se deshace desde ahí');
		}
		const ids = [movimiento.id, movimiento.contrapartida_id].filter((x): x is number => !!x);
		const afectados = await tx
			.select()
			.from(movimientos_fondos)
			.where(inArray(movimientos_fondos.id, ids));
		const cuentasBanco = await tx
			.select({ id: cuentas_fondos.id, tipo: cuentas_fondos.tipo })
			.from(cuentas_fondos)
			.where(
				inArray(
					cuentas_fondos.id,
					afectados.map((m) => m.cuenta_id)
				)
			);
		const bancos = new Set(cuentasBanco.filter((c) => c.tipo === 'banco').map((c) => c.id));
		if (afectados.some((m) => m.conciliado && bancos.has(m.cuenta_id))) {
			error(400, 'Desconciliá el movimiento antes de eliminarlo');
		}
		await tx.delete(movimientos_fondos).where(inArray(movimientos_fondos.id, ids));
		if (chequeSuelto && movimiento.cheque_id) {
			await tx
				.update(cheques)
				.set({ estado: 'anulado', fecha_estado: new Date() })
				.where(and(eq(cheques.id, movimiento.cheque_id), eq(cheques.tipo, 'propio')));
		}
		return afectados.map((m) => m.cuenta_id);
	});
	await refrescarTesoreria(...cuentas);
});

const ConciliarSchema = v.object({
	ids: v.pipe(v.array(v.number()), v.minLength(1)),
	conciliado: v.boolean(),
	fecha: v.optional(fechaTexto)
});

export const conciliarMovimientos = command(ConciliarSchema, async (data) => {
	await requirePermission('finanzas', 'edit');
	const cuentas = await db.transaction(async (tx) => {
		const movimientos = await tx
			.select()
			.from(movimientos_fondos)
			.where(inArray(movimientos_fondos.id, data.ids))
			.for('update');
		for (const movimiento of movimientos) {
			const fecha = data.conciliado
				? data.fecha
					? fechaDesdeInput(data.fecha)
					: movimiento.fecha
				: null;
			await tx
				.update(movimientos_fondos)
				.set({ conciliado: data.conciliado, fecha_conciliacion: fecha })
				.where(eq(movimientos_fondos.id, movimiento.id));
			if (movimiento.tipo === 'pago' && movimiento.cheque_id) {
				await tx
					.update(cheques)
					.set({
						estado: data.conciliado ? 'debitado' : 'emitido',
						fecha_estado: fecha ?? movimiento.fecha
					})
					.where(and(eq(cheques.id, movimiento.cheque_id), eq(cheques.tipo, 'propio')));
			}
			if (movimiento.tipo === 'deposito_cheque' && movimiento.cheque_id) {
				await tx
					.update(cheques)
					.set({
						estado: data.conciliado ? 'acreditado' : 'depositado',
						fecha_estado: fecha ?? movimiento.fecha
					})
					.where(eq(cheques.id, movimiento.cheque_id));
			}
		}
		return [...new Set(movimientos.map((m) => m.cuenta_id))];
	});
	await Promise.all([refrescarTesoreria(...cuentas), refrescarCheques()]);
});

const ChequesSchema = v.object({
	estado: v.optional(v.union([v.picklist(ESTADOS_CHEQUE), v.literal('activos')]), 'activos'),
	busqueda: texto(80)
});

export const getCheques = query(ChequesSchema, async ({ estado, busqueda }) => {
	await requirePermission('finanzas', 'view');
	const termino = busqueda ? `%${busqueda}%` : null;
	return db
		.select({
			id: cheques.id,
			electronico: cheques.electronico,
			banco: cheques.banco,
			numero: cheques.numero,
			librador: cheques.librador,
			cuit_librador: cheques.cuit_librador,
			fecha_emision: cheques.fecha_emision,
			fecha_pago: cheques.fecha_pago,
			importe: cheques.importe,
			moneda: cheques.moneda,
			estado: cheques.estado,
			fecha_estado: cheques.fecha_estado,
			observaciones: cheques.observaciones,
			cliente: contactos.razon_social,
			contacto_id: cheques.contacto_id,
			recibo_id: cheques.recibo_id,
			recibo_numero: recibos.numero,
			cuenta: cuentas_fondos.nombre
		})
		.from(cheques)
		.leftJoin(contactos, eq(contactos.id, cheques.contacto_id))
		.leftJoin(recibos, eq(recibos.id, cheques.recibo_id))
		.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, cheques.cuenta_id))
		.where(
			and(
				eq(cheques.tipo, 'tercero'),
				estado === 'activos'
					? inArray(cheques.estado, ['en_cartera', 'depositado'])
					: eq(cheques.estado, estado),
				termino
					? sql`(${cheques.numero} ilike ${termino} or ${cheques.banco} ilike ${termino} or ${cheques.librador} ilike ${termino} or ${contactos.razon_social} ilike ${termino})`
					: undefined
			)
		)
		.orderBy(asc(cheques.fecha_pago), asc(cheques.id))
		.limit(300);
});

export const getResumenCheques = query(async () => {
	await requirePermission('finanzas', 'view');
	const [fila] = await db
		.select({
			cantidad: sql<number>`count(*) filter (where ${cheques.estado} = 'en_cartera')`.mapWith(
				Number
			),
			total:
				sql<number>`coalesce(sum(${cheques.importe}) filter (where ${cheques.estado} = 'en_cartera' and ${cheques.moneda} = 'ARS'), 0)`.mapWith(
					Number
				),
			al_cobro:
				sql<number>`count(*) filter (where ${cheques.estado} = 'en_cartera' and ${cheques.fecha_pago} <= now())`.mapWith(
					Number
				),
			proximos:
				sql<number>`count(*) filter (where ${cheques.estado} = 'en_cartera' and ${cheques.fecha_pago} > now() and ${cheques.fecha_pago} <= now() + interval '7 days')`.mapWith(
					Number
				),
			depositados: sql<number>`count(*) filter (where ${cheques.estado} = 'depositado')`.mapWith(
				Number
			),
			total_depositado:
				sql<number>`coalesce(sum(${cheques.importe}) filter (where ${cheques.estado} = 'depositado'), 0)`.mapWith(
					Number
				),
			propios: sql<number>`count(*) filter (where ${cheques.estado} = 'emitido')`.mapWith(Number),
			total_propios:
				sql<number>`coalesce(sum(${cheques.importe}) filter (where ${cheques.estado} = 'emitido' and ${cheques.moneda} = 'ARS'), 0)`.mapWith(
					Number
				)
		})
		.from(cheques);
	return fila;
});

const DepositoSchema = v.object({
	cheque_id: v.number(),
	cuenta_id: v.number(),
	fecha: fechaTexto
});

export const depositarCheque = command(DepositoSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	await db.transaction(async (tx) => {
		const cheque = await chequeBloqueado(tx, data.cheque_id);
		if (cheque.estado !== 'en_cartera') error(400, 'Solo se depositan cheques en cartera');
		const cuenta = await cuentaActiva(tx, data.cuenta_id, { moneda: cheque.moneda, tipo: 'banco' });
		const fecha = fechaDesdeInput(data.fecha);
		await tx
			.update(cheques)
			.set({ estado: 'depositado', cuenta_id: cuenta.id, fecha_estado: fecha })
			.where(eq(cheques.id, cheque.id));
		await registrarMovimientoTx(tx, {
			cuenta,
			fecha,
			importe: cheque.importe,
			tipo: 'deposito_cheque',
			descripcion: `Depósito ${describirCheque(cheque)}`,
			usuarioId: user.id,
			chequeId: cheque.id
		});
	});
	await Promise.all([refrescarTesoreria(data.cuenta_id), refrescarCheques()]);
});

const VentaSchema = v.object({
	cheque_id: v.number(),
	cuenta_id: v.number(),
	fecha: fechaTexto,
	acreditado: importePositivo,
	entidad: texto(80)
});

export const venderCheque = command(VentaSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	await db.transaction(async (tx) => {
		const cheque = await chequeBloqueado(tx, data.cheque_id);
		if (cheque.estado !== 'en_cartera') error(400, 'Solo se venden cheques en cartera');
		if (data.acreditado > cheque.importe) {
			error(400, 'Lo acreditado no puede superar el importe del cheque');
		}
		const cuenta = await cuentaActiva(tx, data.cuenta_id, { moneda: cheque.moneda });
		const fecha = fechaDesdeInput(data.fecha);
		const entidad = data.entidad ? ` a ${data.entidad}` : '';
		await tx
			.update(cheques)
			.set({
				estado: 'vendido',
				cuenta_id: cuenta.id,
				fecha_estado: fecha,
				observaciones: data.entidad ? `Vendido${entidad}` : cheque.observaciones
			})
			.where(eq(cheques.id, cheque.id));
		await registrarMovimientoTx(tx, {
			cuenta,
			fecha,
			importe: cheque.importe,
			tipo: 'venta_cheque',
			descripcion: `Venta${entidad} de ${describirCheque(cheque)}`,
			usuarioId: user.id,
			chequeId: cheque.id
		});
		const costo = redondearPrecio(cheque.importe - data.acreditado);
		if (costo > 0) {
			await registrarMovimientoTx(tx, {
				cuenta,
				fecha,
				importe: -costo,
				tipo: 'gasto_bancario',
				descripcion: `Intereses y gastos por la venta de ${describirCheque(cheque)}`,
				usuarioId: user.id,
				chequeId: cheque.id
			});
		}
	});
	await Promise.all([refrescarTesoreria(data.cuenta_id), refrescarCheques()]);
});

export const deshacerDeposito = command(v.number(), async (chequeId) => {
	await requirePermission('finanzas', 'edit');
	const cuentaId = await db.transaction(async (tx) => {
		const cheque = await chequeBloqueado(tx, chequeId);
		if (!['depositado', 'vendido'].includes(cheque.estado)) {
			error(400, 'El cheque no está depositado ni vendido');
		}
		const movimientos = await tx
			.select()
			.from(movimientos_fondos)
			.where(eq(movimientos_fondos.cheque_id, cheque.id));
		if (movimientos.some((m) => m.conciliado)) {
			error(400, 'El movimiento ya está conciliado en el banco: desconciliálo primero');
		}
		await tx.delete(movimientos_fondos).where(eq(movimientos_fondos.cheque_id, cheque.id));
		await tx
			.update(cheques)
			.set({ estado: 'en_cartera', cuenta_id: null, fecha_estado: new Date() })
			.where(eq(cheques.id, cheque.id));
		return cheque.cuenta_id;
	});
	await Promise.all([refrescarTesoreria(...(cuentaId ? [cuentaId] : [])), refrescarCheques()]);
});

const RechazoSchema = v.object({
	cheque_id: v.number(),
	fecha: fechaTexto,
	motivo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el motivo del rechazo'), v.maxLength(200))
});

export const rechazarCheque = command(RechazoSchema, async (data) => {
	await requirePermission('finanzas', 'edit');
	const cuentaId = await db.transaction(async (tx) => {
		const cheque = await chequeBloqueado(tx, data.cheque_id);
		if (!['en_cartera', 'depositado'].includes(cheque.estado)) {
			error(400, 'Solo se rechazan cheques en cartera o depositados sin acreditar');
		}
		const movimientos = await tx
			.select()
			.from(movimientos_fondos)
			.where(eq(movimientos_fondos.cheque_id, cheque.id));
		if (movimientos.some((m) => m.conciliado)) {
			error(400, 'El depósito ya figura conciliado: desconciliálo primero');
		}
		await tx.delete(movimientos_fondos).where(eq(movimientos_fondos.cheque_id, cheque.id));
		await tx
			.update(cheques)
			.set({
				estado: 'rechazado',
				fecha_estado: fechaDesdeInput(data.fecha),
				observaciones: `Rechazado: ${data.motivo}`
			})
			.where(eq(cheques.id, cheque.id));
		return cheque.cuenta_id;
	});
	await Promise.all([refrescarTesoreria(...(cuentaId ? [cuentaId] : [])), refrescarCheques()]);
});

export const getUltimosMovimientos = query(async () => {
	await requirePermission('finanzas', 'view');
	return db
		.select({
			id: movimientos_fondos.id,
			fecha: movimientos_fondos.fecha,
			importe: movimientos_fondos.importe,
			tipo: movimientos_fondos.tipo,
			descripcion: movimientos_fondos.descripcion,
			conciliado: movimientos_fondos.conciliado,
			cuenta_id: movimientos_fondos.cuenta_id,
			cuenta: cuentas_fondos.nombre,
			moneda: cuentas_fondos.moneda
		})
		.from(movimientos_fondos)
		.innerJoin(cuentas_fondos, eq(cuentas_fondos.id, movimientos_fondos.cuenta_id))
		.orderBy(desc(movimientos_fondos.fecha), desc(movimientos_fondos.id))
		.limit(12);
});

async function refrescarTesoreria(...cuentaIds: number[]) {
	await Promise.all([
		getCuentas().refresh(),
		getUltimosMovimientos().refresh(),
		...[...new Set(cuentaIds)].map((cuenta_id) => getMovimientos({ cuenta_id }).refresh())
	]);
}

async function refrescarCheques() {
	await getResumenCheques().refresh();
}
