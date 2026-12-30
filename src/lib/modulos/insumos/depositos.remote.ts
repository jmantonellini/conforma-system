import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import {
	depositosActivos,
	eliminarDepositoTx,
	guardarDepositoTx,
	listarDepositosTx,
	marcarPredeterminadoTx,
	stockPorDeposito,
	transferirEntreDepositosTx
} from './depositos.server';
import { getInsumoById, getInsumosOpciones, getMovimientosInsumos } from './insumos.remote';

const id = v.pipe(v.number(), v.integer(), v.minValue(1));

export const getDepositos = query(async () => {
	await requirePermission('insumos', 'view');
	return db.transaction((tx) => listarDepositosTx(tx));
});

export const getDepositosOpciones = query(async () => depositosActivos(db));

export const getStockPorDeposito = query(id, async (insumoId) => {
	await requirePermission('insumos', 'view');
	return stockPorDeposito(db, insumoId);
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
	sede_id: v.optional(v.nullable(id)),
	activo: v.optional(v.boolean(), true)
});

export const guardarDeposito = command(DepositoSchema, async (datos) => {
	await requirePermission('configuracion', 'edit');
	const valores = {
		codigo: datos.codigo,
		nombre: datos.nombre,
		direccion: datos.direccion || null,
		sede_id: datos.sede_id,
		activo: datos.activo
	};
	await db.transaction((tx) => guardarDepositoTx(tx, datos.id, valores));
	getDepositos().refresh();
	getDepositosOpciones().refresh();
	return { success: true };
});

export const marcarDepositoPredeterminado = command(id, async (depositoId) => {
	await requirePermission('configuracion', 'edit');
	await db.transaction((tx) => marcarPredeterminadoTx(tx, depositoId));
	getDepositos().refresh();
	getDepositosOpciones().refresh();
	return { success: true };
});

export const eliminarDeposito = command(id, async (depositoId) => {
	await requirePermission('configuracion', 'edit');
	await db.transaction((tx) => eliminarDepositoTx(tx, depositoId));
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
		await db.transaction((tx) => transferirEntreDepositosTx(tx, { ...datos, usuario_id: user.id }));
		getStockPorDeposito(datos.insumo_id).refresh();
		getInsumoById(datos.insumo_id).refresh();
		getMovimientosInsumos({ insumo_id: datos.insumo_id, limit: 50 }).refresh();
		getInsumosOpciones().refresh();
		return { success: true };
	}
);
