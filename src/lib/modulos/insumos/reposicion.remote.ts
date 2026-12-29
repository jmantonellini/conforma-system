import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { command, query } from '$app/server';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	depositos,
	grupos_reposicion,
	insumos,
	nombreInsumo,
	reglas_reposicion
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { crearOrdenesReposicionTx } from '#lib/modulos/compras/reposicion.server.ts';
import { dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import { guardarGrupoTx, guardarReglaTx } from './reposicion-reglas.server';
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
	return db
		.select({
			id: grupos_reposicion.id,
			nombre: grupos_reposicion.nombre,
			unidad_id: grupos_reposicion.unidad_id
		})
		.from(grupos_reposicion)
		.orderBy(asc(grupos_reposicion.nombre));
});

export const getReposicionInsumo = query(id, async (insumoId) => {
	await requirePermission('insumos', 'view');
	const [insumo] = await db
		.select({
			unidad_id: insumos.unidad_id,
			grupo_id: grupos_reposicion.id,
			grupo: grupos_reposicion.nombre
		})
		.from(insumos)
		.leftJoin(grupos_reposicion, eq(grupos_reposicion.id, insumos.grupo_reposicion_id))
		.where(eq(insumos.id, insumoId))
		.limit(1);
	if (!insumo) error(404, 'Insumo no encontrado');
	const [reglas, companeros] = await Promise.all([
		db
			.select({
				id: reglas_reposicion.id,
				grupo_id: reglas_reposicion.grupo_id,
				deposito_id: depositos.id,
				deposito: depositos.nombre,
				minimo: reglas_reposicion.minimo,
				maximo: reglas_reposicion.maximo,
				multiplo: reglas_reposicion.multiplo
			})
			.from(reglas_reposicion)
			.innerJoin(depositos, eq(depositos.id, reglas_reposicion.deposito_id))
			.where(
				and(
					eq(depositos.activo, true),
					insumo.grupo_id
						? sql`(${reglas_reposicion.insumo_id} = ${insumoId} or ${reglas_reposicion.grupo_id} = ${insumo.grupo_id})`
						: eq(reglas_reposicion.insumo_id, insumoId)
				)
			)
			.orderBy(asc(depositos.nombre), asc(reglas_reposicion.id)),
		insumo.grupo_id
			? db
					.select({ id: insumos.id, nombre: nombreInsumo })
					.from(insumos)
					.where(
						and(
							eq(insumos.grupo_reposicion_id, insumo.grupo_id),
							eq(insumos.activo, true),
							ne(insumos.id, insumoId)
						)
					)
					.orderBy(asc(insumos.codigo))
			: []
	]);
	return {
		unidad_id: insumo.unidad_id,
		grupo: insumo.grupo_id ? { id: insumo.grupo_id, nombre: insumo.grupo ?? '' } : null,
		reglas,
		companeros
	};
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
		await db.delete(reglas_reposicion).where(eq(reglas_reposicion.id, reglaId));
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
