import { error } from '@sveltejs/kit';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { cheques, cuentas_fondos, movimientos_fondos } from '#lib/server/db/schema/index.ts';
import type { Moneda } from '#lib/utils/moneda.ts';
import type { TipoCuenta, TipoMovimiento } from './tipos';

export const saldoCuenta = sql<number>`coalesce(sum(${movimientos_fondos.importe}), 0)`.mapWith(
	Number
);
export const saldoHoy =
	sql<number>`coalesce(sum(${movimientos_fondos.importe}) filter (where ${movimientos_fondos.fecha} <= now()), 0)`.mapWith(
		Number
	);
export const saldoConciliado =
	sql<number>`coalesce(sum(${movimientos_fondos.importe}) filter (where ${movimientos_fondos.conciliado}), 0)`.mapWith(
		Number
	);
export const SALDO_INICIAL = 'Saldo inicial';
const esSaldoInicial = sql`${movimientos_fondos.tipo} = 'ajuste' and ${movimientos_fondos.descripcion} = ${SALDO_INICIAL}`;
export const saldoInicial = sql<
	number | null
>`(sum(${movimientos_fondos.importe}) filter (where ${esSaldoInicial}))::float8`;
export const fechaSaldoInicial =
	sql<Date | null>`max(${movimientos_fondos.fecha}) filter (where ${esSaldoInicial})`.mapWith(
		movimientos_fondos.fecha
	);
export const pendientesConciliar =
	sql<number>`count(${movimientos_fondos.id}) filter (where not ${movimientos_fondos.conciliado})`.mapWith(
		Number
	);

export async function cuentaActiva(
	tx: Tx,
	cuentaId: number,
	{ moneda, tipo }: { moneda?: Moneda; tipo?: 'caja' | 'banco' } = {}
) {
	const [cuenta] = await tx.select().from(cuentas_fondos).where(eq(cuentas_fondos.id, cuentaId));
	if (!cuenta || !cuenta.activa) error(400, 'La cuenta no existe o está inactiva');
	if (moneda && cuenta.moneda !== moneda) {
		error(400, `La cuenta ${cuenta.nombre} es en ${cuenta.moneda} y el movimiento en ${moneda}`);
	}
	if (tipo && cuenta.tipo !== tipo) {
		error(400, `${cuenta.nombre} no es una cuenta de ${tipo === 'banco' ? 'banco' : 'caja'}`);
	}
	return cuenta;
}

export async function registrarMovimientoTx(
	tx: Tx,
	movimiento: {
		cuenta: { id: number; tipo: TipoCuenta };
		fecha: Date;
		importe: number;
		tipo: TipoMovimiento;
		descripcion: string;
		usuarioId: number;
		reciboId?: number;
		ordenPagoId?: number;
		chequeId?: number;
		contrapartidaId?: number;
		conciliado?: boolean;
		cuentaContableId?: number;
	}
) {
	const conciliado = movimiento.conciliado ?? movimiento.cuenta.tipo === 'caja';
	const [creado] = await tx
		.insert(movimientos_fondos)
		.values({
			cuenta_id: movimiento.cuenta.id,
			fecha: movimiento.fecha,
			importe: movimiento.importe,
			tipo: movimiento.tipo,
			descripcion: movimiento.descripcion,
			recibo_id: movimiento.reciboId ?? null,
			orden_pago_id: movimiento.ordenPagoId ?? null,
			cheque_id: movimiento.chequeId ?? null,
			contrapartida_id: movimiento.contrapartidaId ?? null,
			cuenta_contable_id: movimiento.cuentaContableId ?? null,
			conciliado,
			fecha_conciliacion: conciliado ? movimiento.fecha : null,
			usuario_id: movimiento.usuarioId
		})
		.returning({ id: movimientos_fondos.id });
	return creado.id;
}

export async function chequeBloqueado(tx: Tx, chequeId: number) {
	const [cheque] = await tx
		.select()
		.from(cheques)
		.where(and(eq(cheques.id, chequeId), eq(cheques.tipo, 'tercero')))
		.for('update');
	if (!cheque) error(404, 'Cheque no encontrado');
	return cheque;
}

export const describirCheque = (cheque: { banco: string; numero: string; electronico: boolean }) =>
	`${cheque.electronico ? 'E-cheq' : 'Cheque'} ${cheque.banco} N° ${cheque.numero}`;

export async function chequesEnCarteraTx(tx: Tx, ids: number[], moneda: Moneda) {
	if (!ids.length) return [];
	if (new Set(ids).size !== ids.length) error(400, 'Hay un cheque repetido');
	const cartera = await tx
		.select()
		.from(cheques)
		.where(and(inArray(cheques.id, ids), eq(cheques.tipo, 'tercero')))
		.for('update');
	for (const cheque of cartera) {
		if (cheque.estado !== 'en_cartera')
			error(400, `${describirCheque(cheque)} ya no está en cartera`);
		if (cheque.moneda !== moneda) error(400, `${describirCheque(cheque)} es en otra moneda`);
	}
	if (cartera.length !== ids.length) error(400, 'Hay un cheque que no existe');
	return cartera;
}

export async function conciliarMovimientoTx(
	tx: Tx,
	movimiento: Pick<typeof movimientos_fondos.$inferSelect, 'id' | 'tipo' | 'cheque_id' | 'fecha'>,
	fecha: Date | null,
	referenciaExtracto?: string
) {
	const conciliado = fecha !== null;
	await tx
		.update(movimientos_fondos)
		.set({
			conciliado,
			fecha_conciliacion: fecha,
			...(referenciaExtracto !== undefined && { referencia_extracto: referenciaExtracto })
		})
		.where(eq(movimientos_fondos.id, movimiento.id));
	if (!movimiento.cheque_id) return;
	if (movimiento.tipo === 'pago' || movimiento.tipo === 'egreso') {
		await tx
			.update(cheques)
			.set({ estado: conciliado ? 'debitado' : 'emitido', fecha_estado: fecha ?? movimiento.fecha })
			.where(and(eq(cheques.id, movimiento.cheque_id), eq(cheques.tipo, 'propio')));
	}
	if (movimiento.tipo === 'deposito_cheque') {
		await tx
			.update(cheques)
			.set({
				estado: conciliado ? 'acreditado' : 'depositado',
				fecha_estado: fecha ?? movimiento.fecha
			})
			.where(eq(cheques.id, movimiento.cheque_id));
	}
}
