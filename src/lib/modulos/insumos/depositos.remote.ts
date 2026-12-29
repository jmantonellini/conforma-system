import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { command, query } from '$app/server';
import { and, asc, desc, eq, ne, or } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { depositos, movimientos_insumos } from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import {
	depositoPredeterminadoTx,
	saldoMovimientos,
	transferirInsumoTx,
	verificarEmpleadoActivo
} from './inventario.server';
import { verificarDepositoSinLugaresTx } from './depositos.server';
import { getInsumoById, getInsumosOpciones, getMovimientosInsumos } from './insumos.remote';

const id = v.pipe(v.number(), v.integer(), v.minValue(1));

export const getDepositos = query(async () => {
	await requirePermission('insumos', 'view');
	return db.transaction(async (tx) => {
		await depositoPredeterminadoTx(tx);
		return tx
			.select({
				id: depositos.id,
				codigo: depositos.codigo,
				nombre: depositos.nombre,
				direccion: depositos.direccion,
				predeterminado: depositos.predeterminado,
				activo: depositos.activo
			})
			.from(depositos)
			.orderBy(desc(depositos.predeterminado), desc(depositos.activo), asc(depositos.nombre));
	});
});

export const getDepositosOpciones = query(async () => {
	return db
		.select({
			id: depositos.id,
			nombre: depositos.nombre,
			predeterminado: depositos.predeterminado
		})
		.from(depositos)
		.where(eq(depositos.activo, true))
		.orderBy(desc(depositos.predeterminado), asc(depositos.nombre));
});

export const getStockPorDeposito = query(id, async (insumoId) => {
	await requirePermission('insumos', 'view');
	return db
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
});

const DepositoSchema = v.object({
	id: v.optional(id),
	codigo: v.pipe(
		v.string(),
		v.trim(),
		v.toUpperCase(),
		v.nonEmpty('Indicá un código'),
		v.maxLength(12, 'El código tiene hasta 12 caracteres')
	),
	nombre: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá un nombre'), v.maxLength(80)),
	direccion: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
	activo: v.optional(v.boolean(), true)
});

async function verificarUnicos(datos: v.InferOutput<typeof DepositoSchema>) {
	const repetidos = await db
		.select({ codigo: depositos.codigo })
		.from(depositos)
		.where(
			and(
				datos.id ? ne(depositos.id, datos.id) : undefined,
				or(eq(depositos.codigo, datos.codigo), eq(depositos.nombre, datos.nombre))
			)
		)
		.limit(2);
	if (repetidos.some((fila) => fila.codigo === datos.codigo)) {
		error(400, `Ya hay un depósito con el código ${datos.codigo}`);
	}
	if (repetidos.length) error(400, `Ya hay un depósito llamado ${datos.nombre}`);
}

export const guardarDeposito = command(DepositoSchema, async (datos) => {
	await requirePermission('configuracion', 'edit');
	await verificarUnicos(datos);
	const valores = {
		codigo: datos.codigo,
		nombre: datos.nombre,
		direccion: datos.direccion || null,
		activo: datos.activo
	};
	await db.transaction(async (tx) => {
		if (!datos.id) {
			await tx.insert(depositos).values(valores);
			return;
		}
		const [actual] = await tx
			.select({ predeterminado: depositos.predeterminado })
			.from(depositos)
			.where(eq(depositos.id, datos.id))
			.for('update')
			.limit(1);
		if (!actual) error(404, 'Depósito no encontrado');
		if (actual.predeterminado && !datos.activo) {
			error(400, 'Elegí otro depósito predeterminado antes de desactivar este');
		}
		if (!datos.activo) await verificarDepositoSinLugaresTx(tx, datos.id, { soloActivos: true });
		await tx.update(depositos).set(valores).where(eq(depositos.id, datos.id));
	});
	getDepositos().refresh();
	getDepositosOpciones().refresh();
	return { success: true };
});

export const marcarDepositoPredeterminado = command(id, async (depositoId) => {
	await requirePermission('configuracion', 'edit');
	await db.transaction(async (tx) => {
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
	});
	getDepositos().refresh();
	getDepositosOpciones().refresh();
	return { success: true };
});

export const eliminarDeposito = command(id, async (depositoId) => {
	await requirePermission('configuracion', 'edit');
	await db.transaction(async (tx) => {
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
	});
	getDepositos().refresh();
	getDepositosOpciones().refresh();
	return { success: true };
});

export const transferirInsumo = command(
	v.object({
		insumo_id: id,
		origen_id: id,
		destino_id: id,
		cantidad: v.pipe(v.number(), v.minValue(0.000001, 'La cantidad tiene que ser mayor a 0')),
		empleado_id: id,
		motivo: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500)))
	}),
	async (datos) => {
		const user = await requirePermission('insumos', 'edit');
		await db.transaction(async (tx) => {
			if (!(await verificarEmpleadoActivo(tx, datos.empleado_id))) {
				error(400, 'Seleccioná un empleado activo');
			}
			await transferirInsumoTx(tx, {
				...datos,
				usuario_id: user.id,
				motivo: datos.motivo || 'Transferencia entre depósitos'
			});
		});
		getStockPorDeposito(datos.insumo_id).refresh();
		getInsumoById(datos.insumo_id).refresh();
		getMovimientosInsumos({ insumo_id: datos.insumo_id, limit: 50 }).refresh();
		getInsumosOpciones().refresh();
		return { success: true };
	}
);
