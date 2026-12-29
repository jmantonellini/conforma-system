import { error } from '@sveltejs/kit';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import {
	controlaStockInsumo,
	grupos_reposicion,
	insumos,
	reglas_reposicion
} from '#lib/server/db/schema/index.ts';
import { depositoActivoTx } from './inventario.server';
import { revisarReglasTx } from './reposicion.server';

async function insumoConStockTx(tx: Tx, insumoId: number) {
	const [insumo] = await tx
		.select({
			id: insumos.id,
			unidad_id: insumos.unidad_id,
			grupo_id: insumos.grupo_reposicion_id,
			controla_stock: controlaStockInsumo
		})
		.from(insumos)
		.where(and(eq(insumos.id, insumoId), eq(insumos.activo, true)))
		.for('update')
		.limit(1);
	if (!insumo) error(404, 'Insumo no encontrado o inactivo');
	if (!insumo.controla_stock) error(400, 'Este insumo no lleva stock');
	return insumo;
}

export async function guardarReglaTx(
	tx: Tx,
	{
		id: reglaId,
		insumo_id,
		para_grupo,
		deposito_id,
		...limites
	}: {
		id?: number;
		insumo_id: number;
		para_grupo: boolean;
		deposito_id?: number;
		minimo: number;
		maximo: number;
		multiplo: number;
	}
) {
	if (limites.maximo < limites.minimo) error(400, 'El máximo no puede ser menor al mínimo');
	const insumo = await insumoConStockTx(tx, insumo_id);
	if (para_grupo && !insumo.grupo_id) error(400, 'Este insumo no está en ningún grupo');
	const deposito = await depositoActivoTx(tx, deposito_id);
	const objetivo = para_grupo
		? { insumo_id: null, grupo_id: insumo.grupo_id }
		: { insumo_id, grupo_id: null };
	const [repetida] = await tx
		.select({ id: reglas_reposicion.id })
		.from(reglas_reposicion)
		.where(
			and(
				eq(reglas_reposicion.deposito_id, deposito),
				insumo.grupo_id && para_grupo
					? eq(reglas_reposicion.grupo_id, insumo.grupo_id)
					: eq(reglas_reposicion.insumo_id, insumo_id),
				reglaId ? ne(reglas_reposicion.id, reglaId) : undefined
			)
		)
		.limit(1);
	if (repetida) error(400, 'Ya hay un mínimo y máximo cargado para ese depósito');
	const valores = { ...limites, ...objetivo, deposito_id: deposito, avisada_at: null };
	const [guardada] = reglaId
		? await tx
				.update(reglas_reposicion)
				.set(valores)
				.where(
					and(
						eq(reglas_reposicion.id, reglaId),
						insumo.grupo_id
							? sql`(${reglas_reposicion.insumo_id} = ${insumo_id} or ${reglas_reposicion.grupo_id} = ${insumo.grupo_id})`
							: eq(reglas_reposicion.insumo_id, insumo_id)
					)
				)
				.returning({ id: reglas_reposicion.id })
		: await tx.insert(reglas_reposicion).values(valores).returning({ id: reglas_reposicion.id });
	if (!guardada) error(404, 'No se encontró el mínimo y máximo');
	await revisarReglasTx(tx, eq(reglas_reposicion.id, guardada.id), { avisar: false });
}

export async function guardarGrupoTx(
	tx: Tx,
	{ insumo_id, grupo_id, nombre }: { insumo_id: number; grupo_id: number | null; nombre: string }
) {
	const insumo = await insumoConStockTx(tx, insumo_id);
	if (nombre) {
		const [repetido] = await tx
			.select({ id: grupos_reposicion.id })
			.from(grupos_reposicion)
			.where(
				and(
					eq(sql`lower(${grupos_reposicion.nombre})`, nombre.toLowerCase()),
					grupo_id ? ne(grupos_reposicion.id, grupo_id) : undefined
				)
			)
			.limit(1);
		if (repetido) error(400, `Ya hay un grupo llamado ${nombre}`);
	}
	let destino = grupo_id;
	if (grupo_id) {
		const [grupo] = await tx
			.select({ unidad_id: grupos_reposicion.unidad_id })
			.from(grupos_reposicion)
			.where(eq(grupos_reposicion.id, grupo_id))
			.limit(1);
		if (!grupo) error(404, 'Grupo no encontrado');
		if (grupo.unidad_id !== insumo.unidad_id) {
			error(400, 'Los insumos de un grupo tienen que medirse en la misma unidad');
		}
		if (nombre) {
			await tx.update(grupos_reposicion).set({ nombre }).where(eq(grupos_reposicion.id, grupo_id));
		}
	} else if (nombre) {
		const [creado] = await tx
			.insert(grupos_reposicion)
			.values({ nombre, unidad_id: insumo.unidad_id })
			.returning({ id: grupos_reposicion.id });
		destino = creado.id;
	}
	if (destino === insumo.grupo_id) return;
	await tx.update(insumos).set({ grupo_reposicion_id: destino }).where(eq(insumos.id, insumo_id));
	if (insumo.grupo_id) {
		const [queda] = await tx
			.select({ id: insumos.id })
			.from(insumos)
			.where(eq(insumos.grupo_reposicion_id, insumo.grupo_id))
			.limit(1);
		if (queda) {
			await revisarReglasTx(tx, eq(reglas_reposicion.grupo_id, insumo.grupo_id), {
				avisar: false
			});
		} else {
			await tx.delete(grupos_reposicion).where(eq(grupos_reposicion.id, insumo.grupo_id));
		}
	}
	if (destino) {
		await revisarReglasTx(tx, eq(reglas_reposicion.grupo_id, destino), { avisar: false });
	}
}
