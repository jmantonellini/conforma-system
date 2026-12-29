import { error } from '@sveltejs/kit';
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import { cheques, movimientos_fondos } from '#lib/server/db/schema/index.ts';
import { fechaDesdeInput, fechaInput, sumarDias } from '#lib/utils/fechas.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { numerosEnTexto, sugerirTipo, type LecturaExtracto } from './extractos';
import {
	conciliarMovimientoTx,
	cuentaActiva,
	registrarMovimientoTx,
	saldoConciliado
} from './tesoreria.server';
import { ETIQUETA_MOVIMIENTO } from './tipos';
import type { DatosExtracto } from './extractos.schema';

const DIAS_ANTES = 10;
const DIAS_DESPUES = 10;
const DIAS_DESPUES_CHEQUE = 40;

export async function proponerExtracto(cuentaId: number, lectura: LecturaExtracto) {
	const referencias = lectura.lineas.map((linea) => linea.referencia);
	const [importadas, candidatos, [anterior]] = await Promise.all([
		db
			.select({ referencia: movimientos_fondos.referencia_extracto })
			.from(movimientos_fondos)
			.where(
				and(
					eq(movimientos_fondos.cuenta_id, cuentaId),
					inArray(movimientos_fondos.referencia_extracto, referencias)
				)
			),
		db
			.select({
				id: movimientos_fondos.id,
				fecha: movimientos_fondos.fecha,
				importe: movimientos_fondos.importe,
				descripcion: movimientos_fondos.descripcion,
				cheque_id: movimientos_fondos.cheque_id,
				numero_cheque: cheques.numero
			})
			.from(movimientos_fondos)
			.leftJoin(cheques, eq(cheques.id, movimientos_fondos.cheque_id))
			.where(
				and(
					eq(movimientos_fondos.cuenta_id, cuentaId),
					eq(movimientos_fondos.conciliado, false),
					gte(
						movimientos_fondos.fecha,
						new Date(`${sumarDias(lectura.desde, -DIAS_DESPUES_CHEQUE)}T00:00:00-03:00`)
					),
					lte(
						movimientos_fondos.fecha,
						new Date(`${sumarDias(lectura.hasta, DIAS_ANTES)}T23:59:59-03:00`)
					)
				)
			),
		db
			.select({ saldo: saldoConciliado })
			.from(movimientos_fondos)
			.where(
				and(
					eq(movimientos_fondos.cuenta_id, cuentaId),
					sql`${movimientos_fondos.fecha_conciliacion} < ${new Date(`${lectura.desde}T00:00:00-03:00`)}`
				)
			)
	]);

	const yaImportadas = new Set(importadas.map((fila) => fila.referencia));
	const usados = new Set<number>();
	const lineas = lectura.lineas.map((linea) => {
		if (yaImportadas.has(linea.referencia)) {
			return { ...linea, estado: 'importada' as const, movimiento: null, tipo: null };
		}
		const numeros = numerosEnTexto(`${linea.descripcion} ${linea.comprobante ?? ''}`);
		const opciones = candidatos
			.filter((candidato) => {
				if (usados.has(candidato.id)) return false;
				if (Math.round(candidato.importe * 100) !== Math.round(linea.importe * 100)) return false;
				const dias = diasEntre(fechaInput(candidato.fecha), linea.fecha);
				const tope = candidato.cheque_id ? DIAS_DESPUES_CHEQUE : DIAS_DESPUES;
				return dias >= -DIAS_ANTES && dias <= tope;
			})
			.map((candidato) => {
				const numero = candidato.numero_cheque?.replace(/^0+/, '');
				const mismoCheque = !!numero && numeros.has(numero);
				const dias = Math.abs(diasEntre(fechaInput(candidato.fecha), linea.fecha));
				return { candidato, puntaje: (mismoCheque ? -1000 : 0) + dias };
			})
			.sort((a, b) => a.puntaje - b.puntaje);
		const elegido = opciones[0]?.candidato;
		if (elegido) {
			usados.add(elegido.id);
			return {
				...linea,
				estado: 'coincide' as const,
				movimiento: {
					id: elegido.id,
					fecha: elegido.fecha,
					descripcion: elegido.descripcion
				},
				tipo: null
			};
		}
		return { ...linea, estado: 'nueva' as const, movimiento: null, tipo: sugerirTipo(linea) };
	});

	return {
		desde: lectura.desde,
		hasta: lectura.hasta,
		saldoInicial: lectura.saldoInicial,
		saldoFinal: lectura.saldoFinal,
		saldoSistemaAntes: anterior?.saldo ?? 0,
		lineas
	};
}

function diasEntre(desde: string, hasta: string) {
	return Math.round(
		(Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000
	);
}

export type PropuestaExtracto = Awaited<ReturnType<typeof proponerExtracto>>;

export async function aplicarExtractoTx(tx: Tx, data: DatosExtracto, usuarioId: number) {
	const cuenta = await cuentaActiva(tx, data.cuenta_id);
	if (cuenta.tipo === 'caja') error(400, 'Los extractos se importan en cuentas de banco');

	const existentes = new Set(
		(
			await tx
				.select({ referencia: movimientos_fondos.referencia_extracto })
				.from(movimientos_fondos)
				.where(
					and(
						eq(movimientos_fondos.cuenta_id, cuenta.id),
						inArray(
							movimientos_fondos.referencia_extracto,
							data.lineas.map((l) => l.referencia)
						)
					)
				)
		).map((fila) => fila.referencia)
	);

	const ids = data.lineas.flatMap((l) =>
		l.accion === 'conciliar' && l.movimiento_id ? [l.movimiento_id] : []
	);
	if (new Set(ids).size !== ids.length) error(400, 'Un movimiento quedó elegido para dos líneas');
	const movimientos = new Map(
		(ids.length
			? await tx
					.select()
					.from(movimientos_fondos)
					.where(inArray(movimientos_fondos.id, ids))
					.for('update')
			: []
		).map((m) => [m.id, m])
	);

	let conciliados = 0;
	let creados = 0;
	let repetidos = 0;
	for (const linea of data.lineas) {
		if (existentes.has(linea.referencia)) {
			repetidos++;
			continue;
		}
		const fecha = fechaDesdeInput(linea.fecha);
		if (linea.accion === 'conciliar') {
			const movimiento = linea.movimiento_id ? movimientos.get(linea.movimiento_id) : undefined;
			if (!movimiento || movimiento.cuenta_id !== cuenta.id) {
				error(400, `El movimiento elegido para "${linea.descripcion}" no es de esta cuenta`);
			}
			if (movimiento.conciliado) {
				error(400, `"${movimiento.descripcion}" ya estaba conciliado: volvé a leer el extracto`);
			}
			if (Math.round(movimiento.importe * 100) !== Math.round(linea.importe * 100)) {
				error(400, `El importe de "${linea.descripcion}" no coincide con el movimiento elegido`);
			}
			await conciliarMovimientoTx(tx, movimiento, fecha, linea.referencia);
			conciliados++;
			continue;
		}
		const tipo = linea.tipo ?? (linea.importe > 0 ? 'ingreso' : 'egreso');
		if (tipo === 'ingreso' && linea.importe < 0)
			error(400, `"${linea.descripcion}" es un débito: no puede ser un ingreso`);
		if ((tipo === 'egreso' || tipo === 'gasto_bancario') && linea.importe > 0) {
			error(
				400,
				`"${linea.descripcion}" es un crédito: no puede ser ${ETIQUETA_MOVIMIENTO[tipo].toLowerCase()}`
			);
		}
		const creadoId = await registrarMovimientoTx(tx, {
			cuenta,
			fecha,
			importe: redondearPrecio(linea.importe),
			tipo,
			descripcion: linea.descripcion,
			usuarioId,
			conciliado: true
		});
		await tx
			.update(movimientos_fondos)
			.set({ referencia_extracto: linea.referencia })
			.where(eq(movimientos_fondos.id, creadoId));
		creados++;
	}
	return { cuenta_id: cuenta.id, conciliados, creados, repetidos };
}
