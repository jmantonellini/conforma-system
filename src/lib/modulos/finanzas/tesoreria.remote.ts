import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	cheques,
	contactos,
	cuentas_fondos,
	movimientos_fondos,
	recibos
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import {
	fechaSaldoInicial,
	pendientesConciliar,
	saldoConciliado,
	saldoCuenta,
	saldoHoy,
	saldoInicial,
	guardarCuentaTx,
	registrarMovimientoManualTx,
	transferirTx,
	eliminarMovimientoTx,
	conciliarMovimientosTx,
	depositarChequeTx,
	venderChequeTx,
	deshacerDepositoTx,
	rechazarChequeTx
} from './tesoreria.server';
import { ESTADOS_CHEQUE, formatearRecibo } from './tipos';
import { getChequeras } from './chequeras.remote';
import {
	ConciliarSchema,
	CuentaSchema,
	DepositoSchema,
	MovimientoManualSchema,
	RechazoSchema,
	TransferenciaSchema,
	VentaSchema
} from './tesoreria.schema';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');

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
			cuenta_contable_id: cuentas_fondos.cuenta_contable_id,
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

export const guardarCuenta = command(CuentaSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	await db.transaction((tx) => guardarCuentaTx(tx, data, user));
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
			cuenta_contable_id: cuentas_fondos.cuenta_contable_id,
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

export const registrarMovimiento = command(MovimientoManualSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	await db.transaction((tx) => registrarMovimientoManualTx(tx, data, user));
	await refrescarTesoreria(data.cuenta_id);
	if (data.cheque) {
		await Promise.all([getResumenCheques().refresh(), getChequeras(data.cuenta_id).refresh()]);
	}
});

export const transferirEntreCuentas = command(TransferenciaSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	await db.transaction((tx) => transferirTx(tx, data, user));
	await refrescarTesoreria(data.origen_id, data.destino_id);
});

export const eliminarMovimiento = command(v.number(), async (id) => {
	await requirePermission('finanzas', 'delete');
	const cuentas = await db.transaction((tx) => eliminarMovimientoTx(tx, id));
	await refrescarTesoreria(...cuentas);
});

export const conciliarMovimientos = command(ConciliarSchema, async (data) => {
	await requirePermission('finanzas', 'edit');
	const cuentas = await db.transaction((tx) => conciliarMovimientosTx(tx, data));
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

export const depositarCheque = command(DepositoSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	await db.transaction((tx) => depositarChequeTx(tx, data, user));
	await Promise.all([refrescarTesoreria(data.cuenta_id), refrescarCheques()]);
});

export const venderCheque = command(VentaSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	await db.transaction((tx) => venderChequeTx(tx, data, user));
	await Promise.all([refrescarTesoreria(data.cuenta_id), refrescarCheques()]);
});

export const deshacerDeposito = command(v.number(), async (chequeId) => {
	await requirePermission('finanzas', 'edit');
	const cuentaId = await db.transaction((tx) => deshacerDepositoTx(tx, chequeId));
	await Promise.all([refrescarTesoreria(...(cuentaId ? [cuentaId] : [])), refrescarCheques()]);
});

export const rechazarCheque = command(RechazoSchema, async (data) => {
	await requirePermission('finanzas', 'edit');
	const cuentaId = await db.transaction((tx) => rechazarChequeTx(tx, data));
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
