import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { crearOrdenesReposicionTx } from '#lib/modulos/compras/reposicion.server.ts';
import { dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import {
	eliminarReglaTx,
	guardarGrupoTx,
	guardarReglaTx,
	gruposReposicion,
	reposicionDeInsumo
} from './reposicion-reglas.server';
import { situacionReposicion } from './reposicion.server';

const id = v.pipe(v.number(), v.integer(), v.minValue(1));
const positivo = (mensaje: string) => v.pipe(v.number(mensaje), v.minValue(0.0001, mensaje));

export const getReposicion = query(async () => {
	await requirePermission('insumos', 'view');
	return situacionReposicion();
});

export const getResumenReposicion = query(async () => {
	await requirePermission('insumos', 'view');
	const reglas = await situacionReposicion();
	return {
		reglas: reglas.length,
		pendientes: reglas.filter((regla) => regla.estado === 'reponer').length
	};
});

export const getGruposReposicion = query(async () => {
	await requirePermission('insumos', 'view');
	return gruposReposicion(db);
});

export const getReposicionInsumo = query(id, async (insumoId) => {
	await requirePermission('insumos', 'view');
	return reposicionDeInsumo(db, insumoId);
});

function refrescar(insumoId: number) {
	getReposicionInsumo(insumoId).refresh();
	getGruposReposicion().refresh();
}

export const guardarReglaReposicion = command(
	v.object({
		id: v.optional(id),
		insumo_id: id,
		para_grupo: v.optional(v.boolean(), false),
		deposito_id: v.optional(id),
		minimo: positivo('El mínimo tiene que ser mayor a 0'),
		maximo: positivo('El máximo tiene que ser mayor a 0'),
		multiplo: v.optional(positivo('El múltiplo tiene que ser mayor a 0'), 1)
	}),
	async (regla) => {
		await requirePermission('insumos', 'edit');
		await db.transaction((tx) => guardarReglaTx(tx, regla));
		refrescar(regla.insumo_id);
		return { success: true };
	}
);

export const eliminarReglaReposicion = command(
	v.object({ id, insumo_id: id }),
	async ({ id: reglaId, insumo_id }) => {
		await requirePermission('insumos', 'edit');
		await db.transaction((tx) => eliminarReglaTx(tx, reglaId));
		refrescar(insumo_id);
		return { success: true };
	}
);

export const guardarGrupoInsumo = command(
	v.object({
		insumo_id: id,
		grupo_id: v.nullable(id),
		nombre: v.optional(
			v.pipe(v.string(), v.trim(), v.maxLength(60, 'El nombre tiene hasta 60 caracteres')),
			''
		)
	}),
	async (grupo) => {
		await requirePermission('insumos', 'edit');
		await db.transaction((tx) => guardarGrupoTx(tx, grupo));
		refrescar(grupo.insumo_id);
		return { success: true };
	}
);

export const crearOrdenesReposicion = command(
	v.pipe(
		v.array(
			v.object({
				regla_id: id,
				insumo_id: id,
				cantidad: positivo('Las cantidades tienen que ser mayores a 0')
			})
		),
		v.minLength(1, 'Elegí al menos un insumo'),
		v.maxLength(300)
	),
	async (items) => {
		const user = await requirePermission('compras', 'create');
		await requirePermission('insumos', 'view');
		const dolar = await dolarBNA();
		const ordenes = await db.transaction((tx) =>
			crearOrdenesReposicionTx(tx, items, {
				usuario_id: user.id,
				empleado_id: user.empleado_id ?? null,
				tipoCambio: dolar?.venta ?? null
			})
		);
		getReposicion().refresh();
		return { ordenes };
	}
);
