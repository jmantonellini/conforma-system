import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { cheques, movimientos_fondos } from '#lib/server/db/schema/index.ts';
import { fechaInput, sumarDias } from '#lib/utils/fechas.ts';
import { numerosEnTexto, sugerirTipo, type LecturaExtracto } from './extractos';
import { saldoConciliado } from './tesoreria.server';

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
