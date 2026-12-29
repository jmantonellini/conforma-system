import { error } from '@sveltejs/kit';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { cheques, cuentas_fondos, movimientos_fondos } from '#lib/server/db/schema/index.ts';
import type { Moneda } from '#lib/utils/moneda.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { chequePropioLibre } from './chequeras.server';
import { cuentasImputables } from './contabilidad.server';
import type { TipoCuenta, TipoMovimiento } from './tipos';
import type {
	DatosConciliacion,
	DatosCuenta,
	DatosDeposito,
	DatosMovimiento,
	DatosRechazo,
	DatosTransferencia,
	DatosVenta
} from './tesoreria.schema';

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

type Usuario = { id: number; username: string };

export async function guardarCuentaTx(tx: Tx, data: DatosCuenta, user: Usuario) {
	const valores = {
		nombre: data.nombre,
		tipo: data.tipo,
		moneda: data.moneda,
		banco: data.tipo !== 'caja' ? data.banco || null : null,
		numero: data.tipo !== 'caja' ? data.numero || null : null,
		cbu: data.tipo !== 'caja' ? data.cbu || null : null,
		alias: data.tipo !== 'caja' ? data.alias || null : null,
		activa: data.activa,
		cuenta_contable_id: data.cuenta_contable_id
	};
	if (data.cuenta_contable_id) await cuentasImputables(tx, [data.cuenta_contable_id]);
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
}

export async function registrarMovimientoManualTx(tx: Tx, data: DatosMovimiento, user: Usuario) {
	const entrada = data.tipo === 'ingreso' || (data.tipo === 'ajuste' && data.sentido === 'entrada');
	if (data.cuenta_contable_id) await cuentasImputables(tx, [data.cuenta_contable_id]);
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
			chequeId: cheque.id,
			cuentaContableId: data.cuenta_contable_id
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
		usuarioId: user.id,
		cuentaContableId: data.cuenta_contable_id
	});
}

export async function transferirTx(tx: Tx, data: DatosTransferencia, user: Usuario) {
	if (data.origen_id === data.destino_id) error(400, 'Elegí dos cuentas distintas');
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
}

export async function eliminarMovimientoTx(tx: Tx, id: number) {
	const [movimiento] = await tx
		.select()
		.from(movimientos_fondos)
		.where(eq(movimientos_fondos.id, id))
		.for('update');
	if (!movimiento) error(404, 'Movimiento no encontrado');
	const chequeSuelto = !!movimiento.cheque_id && movimiento.tipo === 'egreso';
	if (movimiento.recibo_id || movimiento.orden_pago_id || (movimiento.cheque_id && !chequeSuelto)) {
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
	const bancos = new Set(cuentasBanco.filter((c) => c.tipo !== 'caja').map((c) => c.id));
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
}

export async function conciliarMovimientosTx(tx: Tx, data: DatosConciliacion) {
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
		await conciliarMovimientoTx(tx, movimiento, fecha);
	}
	return [...new Set(movimientos.map((m) => m.cuenta_id))];
}

export async function depositarChequeTx(tx: Tx, data: DatosDeposito, user: Usuario) {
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
}

export async function venderChequeTx(tx: Tx, data: DatosVenta, user: Usuario) {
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
}

export async function deshacerDepositoTx(tx: Tx, chequeId: number) {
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
}

export async function rechazarChequeTx(tx: Tx, data: DatosRechazo) {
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
}
