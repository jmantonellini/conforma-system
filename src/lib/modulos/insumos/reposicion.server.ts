import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import {
	contactos,
	depositos,
	grupos_reposicion,
	insumo_presentaciones,
	insumo_proveedores,
	insumos,
	movimientos_insumos,
	nombreInsumo,
	orden_compra_lineas,
	ordenes_compra,
	proveedores,
	reglas_reposicion,
	unidadInsumo,
	unidades_medida
} from '#lib/server/db/schema/index.ts';
import { notificar } from '#lib/modulos/notificaciones/notificaciones.server.ts';
import { ESTADOS_ABIERTOS } from '#lib/modulos/compras/tipos.ts';
import { esProveedorHabitual } from './proveedores.server';
import { calcularReposicion, redondearCantidad } from './reposicion';
import { saldoMovimientos } from './saldo.server';

const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });

const insumoDeRegla = or(
	eq(reglas_reposicion.insumo_id, insumos.id),
	eq(reglas_reposicion.grupo_id, insumos.grupo_reposicion_id)
);

export async function revisarReglasTx(tx: Tx, condicion: SQL | undefined, { avisar = true } = {}) {
	const reglas = await tx
		.select({
			id: reglas_reposicion.id,
			minimo: reglas_reposicion.minimo,
			avisada_at: reglas_reposicion.avisada_at,
			deposito: depositos.nombre,
			sede_id: depositos.sede_id,
			grupo: grupos_reposicion.nombre,
			nombre: sql<string>`min(${nombreInsumo})`,
			unidad: sql<string>`min(${unidadInsumo})`,
			stock: sql<number>`coalesce(sum(${tx
				.select({ saldo: saldoMovimientos })
				.from(movimientos_insumos)
				.where(
					and(
						eq(movimientos_insumos.insumo_id, insumos.id),
						eq(movimientos_insumos.deposito_id, reglas_reposicion.deposito_id)
					)
				)}), 0)`.mapWith(Number)
		})
		.from(reglas_reposicion)
		.innerJoin(depositos, eq(depositos.id, reglas_reposicion.deposito_id))
		.innerJoin(insumos, and(insumoDeRegla, eq(insumos.activo, true)))
		.leftJoin(grupos_reposicion, eq(grupos_reposicion.id, reglas_reposicion.grupo_id))
		.where(and(eq(depositos.activo, true), condicion))
		.groupBy(reglas_reposicion.id, depositos.id, grupos_reposicion.id);
	for (const regla of reglas) {
		const falta = regla.stock < regla.minimo;
		if (falta === !!regla.avisada_at) continue;
		const [cambiada] = await tx
			.update(reglas_reposicion)
			.set({ avisada_at: falta ? new Date() : null })
			.where(
				and(
					eq(reglas_reposicion.id, regla.id),
					falta ? isNull(reglas_reposicion.avisada_at) : undefined
				)
			)
			.returning({ id: reglas_reposicion.id });
		if (!falta || !avisar || !cambiada) continue;
		await notificar(
			{ permisos: [{ modulo: 'compras', accion: 'create' }], administradores: true },
			{
				modulo: 'insumo',
				titulo: `Reponer ${regla.grupo ?? regla.nombre}`,
				mensaje: `Quedan ${formato.format(regla.stock)} ${regla.unidad} en ${regla.deposito}. El mínimo es ${formato.format(regla.minimo)}.`,
				link: '/insumos/reponer'
			},
			{ ejecutor: tx, sedeId: regla.sede_id }
		);
	}
}

const reglasDeInsumo = (ejecutor: Ejecutor, insumoId: number) =>
	or(
		eq(reglas_reposicion.insumo_id, insumoId),
		inArray(
			reglas_reposicion.grupo_id,
			ejecutor
				.select({ id: insumos.grupo_reposicion_id })
				.from(insumos)
				.where(eq(insumos.id, insumoId))
		)
	);

export async function avisarReposicionTx(tx: Tx, insumoId: number, depositoIds: number[]) {
	const condicion = and(
		inArray(reglas_reposicion.deposito_id, depositoIds),
		reglasDeInsumo(tx, insumoId)
	);
	const reglas = await tx
		.select({ id: reglas_reposicion.id })
		.from(reglas_reposicion)
		.where(condicion);
	if (!reglas.length) return;
	await revisarReglasTx(
		tx,
		inArray(
			reglas_reposicion.id,
			reglas.map((regla) => regla.id)
		)
	);
}

export async function situacionReposicion(ejecutor: Ejecutor = db) {
	const reglas = await ejecutor
		.select({
			id: reglas_reposicion.id,
			insumo_id: reglas_reposicion.insumo_id,
			grupo_id: reglas_reposicion.grupo_id,
			grupo: grupos_reposicion.nombre,
			unidad_grupo: unidades_medida.codigo,
			deposito_id: depositos.id,
			deposito: depositos.nombre,
			minimo: reglas_reposicion.minimo,
			maximo: reglas_reposicion.maximo,
			multiplo: reglas_reposicion.multiplo
		})
		.from(reglas_reposicion)
		.innerJoin(depositos, eq(depositos.id, reglas_reposicion.deposito_id))
		.leftJoin(grupos_reposicion, eq(grupos_reposicion.id, reglas_reposicion.grupo_id))
		.leftJoin(unidades_medida, eq(unidades_medida.id, grupos_reposicion.unidad_id))
		.where(eq(depositos.activo, true));
	if (!reglas.length) return [];

	const conRegla = ejecutor.select({ id: reglas_reposicion.insumo_id }).from(reglas_reposicion);
	const gruposConRegla = ejecutor
		.select({ id: reglas_reposicion.grupo_id })
		.from(reglas_reposicion);
	const candidatos = await ejecutor
		.select({
			id: insumos.id,
			codigo: insumos.codigo,
			nombre: nombreInsumo,
			unidad: unidadInsumo,
			grupo_id: insumos.grupo_reposicion_id,
			proveedor_id: proveedores.id,
			proveedor: contactos.razon_social,
			ultima_compra: insumo_proveedores.ultima_compra,
			presentacion: insumo_presentaciones.nombre,
			factor: sql<number>`coalesce(${insumo_presentaciones.factor}, 1)`.mapWith(Number)
		})
		.from(insumos)
		.leftJoin(insumo_proveedores, esProveedorHabitual)
		.leftJoin(
			proveedores,
			and(eq(proveedores.id, insumo_proveedores.proveedor_id), eq(proveedores.activo, true))
		)
		.leftJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.leftJoin(
			insumo_presentaciones,
			and(
				eq(insumo_presentaciones.id, insumo_proveedores.presentacion_id),
				eq(insumo_presentaciones.activo, true)
			)
		)
		.where(
			and(
				eq(insumos.activo, true),
				or(inArray(insumos.id, conRegla), inArray(insumos.grupo_reposicion_id, gruposConRegla))
			)
		)
		.orderBy(asc(insumos.codigo));
	if (!candidatos.length) return [];
	const ids = candidatos.map((insumo) => insumo.id);

	const saldos = await ejecutor
		.select({
			insumo_id: movimientos_insumos.insumo_id,
			deposito_id: movimientos_insumos.deposito_id,
			cantidad: saldoMovimientos
		})
		.from(movimientos_insumos)
		.where(inArray(movimientos_insumos.insumo_id, ids))
		.groupBy(movimientos_insumos.insumo_id, movimientos_insumos.deposito_id);
	const destino = sql<number>`coalesce(${ordenes_compra.deposito_id}, (select d.id from ${depositos} d where d.predeterminado limit 1))`;
	const pendientes = await ejecutor
		.select({
			insumo_id: orden_compra_lineas.insumo_id,
			deposito_id: destino.mapWith(Number),
			cantidad:
				sql<number>`sum(greatest(${orden_compra_lineas.cantidad} - ${orden_compra_lineas.cantidad_recibida}, 0) * ${orden_compra_lineas.factor})`.mapWith(
					Number
				)
		})
		.from(orden_compra_lineas)
		.innerJoin(ordenes_compra, eq(ordenes_compra.id, orden_compra_lineas.orden_compra_id))
		.where(
			and(
				inArray(orden_compra_lineas.insumo_id, ids),
				inArray(ordenes_compra.estado, [...ESTADOS_ABIERTOS])
			)
		)
		.groupBy(orden_compra_lineas.insumo_id, sql`2`);

	const indexar = (filas: { insumo_id: number | null; deposito_id: number; cantidad: number }[]) =>
		new Map(filas.map((fila) => [`${fila.insumo_id}-${fila.deposito_id}`, fila.cantidad]));
	const stockDe = indexar(saldos);
	const enCaminoDe = indexar(pendientes);

	return reglas
		.flatMap((regla) => {
			const opciones = candidatos
				.filter((insumo) =>
					regla.grupo_id ? insumo.grupo_id === regla.grupo_id : insumo.id === regla.insumo_id
				)
				.map((insumo) => ({
					...insumo,
					stock: stockDe.get(`${insumo.id}-${regla.deposito_id}`) ?? 0,
					en_camino: enCaminoDe.get(`${insumo.id}-${regla.deposito_id}`) ?? 0
				}))
				.sort(
					(a, b) =>
						Number(!!b.proveedor_id) - Number(!!a.proveedor_id) ||
						(b.ultima_compra?.getTime() ?? 0) - (a.ultima_compra?.getTime() ?? 0)
				);
			if (!opciones.length) return [];
			const sumar = (clave: 'stock' | 'en_camino') =>
				redondearCantidad(opciones.reduce((total, opcion) => total + opcion[clave], 0));
			const stock = sumar('stock');
			const en_camino = sumar('en_camino');
			return {
				id: regla.id,
				grupo: regla.grupo,
				nombre: regla.grupo ?? opciones[0].nombre,
				unidad: regla.unidad_grupo ?? opciones[0].unidad,
				deposito_id: regla.deposito_id,
				deposito: regla.deposito,
				minimo: regla.minimo,
				maximo: regla.maximo,
				multiplo: regla.multiplo,
				stock,
				en_camino,
				...calcularReposicion({ ...regla, stock, enCamino: en_camino }),
				opciones
			};
		})
		.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.deposito_id - b.deposito_id);
}

export async function verificarUnidadDeGrupo(
	insumo: { id: number } | { codigo: string },
	unidadId: number | undefined,
	ejecutor: Ejecutor = db
) {
	const [actual] = await ejecutor
		.select({ codigo: insumos.codigo, grupo: grupos_reposicion.nombre })
		.from(insumos)
		.innerJoin(grupos_reposicion, eq(grupos_reposicion.id, insumos.grupo_reposicion_id))
		.where(
			and(
				'id' in insumo ? eq(insumos.id, insumo.id) : eq(insumos.codigo, insumo.codigo),
				sql`${grupos_reposicion.unidad_id} is distinct from ${unidadId ?? null}`
			)
		)
		.limit(1);
	if (actual) {
		error(
			400,
			`${actual.codigo} está en el grupo ${actual.grupo}, que se mide en otra unidad. Sacalo del grupo antes de cambiarle la unidad`
		);
	}
}
