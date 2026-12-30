import { error } from '@sveltejs/kit';
import { and, asc, count, desc, eq, inArray, ne, or } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import { limiteDeSede } from '#lib/server/db/sede.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import {
	depositos,
	lugares,
	movimientos_insumos,
	ordenes_entrega,
	sedes
} from '#lib/server/db/schema/index.ts';
import { ESTADOS_ENTREGA_ABIERTOS } from '#lib/modulos/entregas/tipos.ts';
import {
	depositoPredeterminadoTx,
	exigirEmpleadoActivoTx,
	saldoMovimientos,
	transferirInsumoTx
} from './inventario.server';

export async function listarDepositosTx(tx: Tx) {
	if ((await limiteDeSede(tx)) === null) await depositoPredeterminadoTx(tx);
	return tx
		.select({
			id: depositos.id,
			codigo: depositos.codigo,
			nombre: depositos.nombre,
			direccion: depositos.direccion,
			sede_id: depositos.sede_id,
			sede: sedes.nombre,
			predeterminado: depositos.predeterminado,
			activo: depositos.activo
		})
		.from(depositos)
		.leftJoin(sedes, eq(sedes.id, depositos.sede_id))
		.orderBy(desc(depositos.predeterminado), desc(depositos.activo), asc(depositos.nombre));
}

export async function depositosActivos(ejecutor: Ejecutor) {
	const activos = await ejecutor
		.select({
			id: depositos.id,
			nombre: depositos.nombre,
			predeterminado: depositos.predeterminado
		})
		.from(depositos)
		.where(eq(depositos.activo, true))
		.orderBy(desc(depositos.predeterminado), asc(depositos.nombre));
	return activos.length === 1 ? [{ ...activos[0], predeterminado: true }] : activos;
}

export const stockPorDeposito = (ejecutor: Ejecutor, insumoId: number) =>
	ejecutor
		.select({
			deposito_id: depositos.id,
			nombre: depositos.nombre,
			predeterminado: depositos.predeterminado,
			stock: saldoMovimientos
		})
		.from(movimientos_insumos)
		.innerJoin(depositos, eq(depositos.id, movimientos_insumos.deposito_id))
		.where(eq(movimientos_insumos.insumo_id, insumoId))
		.groupBy(depositos.id)
		.orderBy(desc(depositos.predeterminado), asc(depositos.nombre));

async function exigirDepositoUnicoTx(
	tx: Tx,
	id: number | undefined,
	{ codigo, nombre }: { codigo: string; nombre: string }
) {
	const repetidos = await tx
		.select({ codigo: depositos.codigo })
		.from(depositos)
		.where(
			and(
				id ? ne(depositos.id, id) : undefined,
				or(eq(depositos.codigo, codigo), eq(depositos.nombre, nombre))
			)
		)
		.limit(2);
	if (repetidos.some((fila) => fila.codigo === codigo)) {
		error(400, `Ya hay un depósito con el código ${codigo}`);
	}
	if (repetidos.length) error(400, `Ya hay un depósito llamado ${nombre}`);
}

export async function transferirEntreDepositosTx(
	tx: Tx,
	{
		motivo,
		...datos
	}: Omit<Parameters<typeof transferirInsumoTx>[1], 'motivo'> & { motivo?: string }
) {
	await exigirEmpleadoActivoTx(tx, datos.empleado_id);
	await transferirInsumoTx(tx, { ...datos, motivo: motivo || 'Transferencia entre depósitos' });
}

export async function verificarDepositoSinLugaresTx(
	tx: Tx,
	depositoId: number,
	{ soloActivos }: { soloActivos: boolean }
) {
	const [{ total }] = await tx
		.select({ total: count() })
		.from(lugares)
		.where(
			and(eq(lugares.deposito_id, depositoId), soloActivos ? eq(lugares.activo, true) : undefined)
		);
	if (total) {
		error(
			400,
			`El depósito abastece ${total === 1 ? 'a 1 lugar' : `a ${total} lugares`} de entrega. Pasalos a otro depósito primero`
		);
	}
	const [{ ordenes }] = await tx
		.select({ ordenes: count() })
		.from(ordenes_entrega)
		.where(
			and(
				eq(ordenes_entrega.deposito_id, depositoId),
				soloActivos ? inArray(ordenes_entrega.estado, [...ESTADOS_ENTREGA_ABIERTOS]) : undefined
			)
		);
	if (ordenes) {
		error(
			400,
			soloActivos
				? `El depósito tiene ${ordenes === 1 ? '1 orden' : `${ordenes} órdenes`} de entrega sin terminar`
				: 'El depósito tiene órdenes de entrega: desactivalo en lugar de eliminarlo'
		);
	}
}

export async function guardarDepositoTx(
	tx: Tx,
	id: number | undefined,
	valores: {
		codigo: string;
		nombre: string;
		direccion: string | null;
		sede_id?: number | null;
		activo: boolean;
	}
) {
	await exigirExistentes(tx, sedes, valores.sede_id, 'Sede no encontrada');
	await exigirDepositoUnicoTx(tx, id, valores);
	if (!id) {
		await tx.insert(depositos).values(valores);
		return;
	}
	const [actual] = await tx
		.select({ predeterminado: depositos.predeterminado })
		.from(depositos)
		.where(eq(depositos.id, id))
		.for('update')
		.limit(1);
	if (!actual) error(404, 'Depósito no encontrado');
	if (actual.predeterminado && !valores.activo) {
		error(400, 'Elegí otro depósito predeterminado antes de desactivar este');
	}
	if (!valores.activo) await verificarDepositoSinLugaresTx(tx, id, { soloActivos: true });
	await tx.update(depositos).set(valores).where(eq(depositos.id, id));
}

export async function marcarPredeterminadoTx(tx: Tx, depositoId: number) {
	const [deposito] = await tx
		.select({ activo: depositos.activo })
		.from(depositos)
		.where(eq(depositos.id, depositoId))
		.limit(1);
	if (!deposito) error(404, 'Depósito no encontrado');
	if (!deposito.activo) error(400, 'Activá el depósito antes de hacerlo predeterminado');
	await tx
		.update(depositos)
		.set({ predeterminado: false })
		.where(eq(depositos.predeterminado, true));
	await tx.update(depositos).set({ predeterminado: true }).where(eq(depositos.id, depositoId));
}

export async function eliminarDepositoTx(tx: Tx, depositoId: number) {
	const [deposito] = await tx
		.select({ predeterminado: depositos.predeterminado })
		.from(depositos)
		.where(eq(depositos.id, depositoId))
		.for('update')
		.limit(1);
	if (!deposito) error(404, 'Depósito no encontrado');
	if (deposito.predeterminado) error(400, 'No se puede eliminar el depósito predeterminado');
	const [usado] = await tx
		.select({ id: movimientos_insumos.id })
		.from(movimientos_insumos)
		.where(eq(movimientos_insumos.deposito_id, depositoId))
		.limit(1);
	if (usado) error(400, 'El depósito tiene movimientos: desactivalo en lugar de eliminarlo');
	await verificarDepositoSinLugaresTx(tx, depositoId, { soloActivos: false });
	await tx.delete(depositos).where(eq(depositos.id, depositoId));
}
