import { secuencial } from '#lib/server/db/index.ts';
import { error } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { limiteDeSede } from '#lib/server/db/sede.ts';
import { hayStockSuficiente } from '#lib/modulos/insumos/inventario.ts';
import {
	depositos,
	empleados,
	controlaStockInsumo,
	insumos,
	movimientos_insumos,
	producto_componentes,
	producto_insumos
} from '#lib/server/db/schema/index.ts';
import type { MaterialSnapshot } from '#lib/modulos/ventas/tipos.ts';
import { avisarReposicionTx } from './reposicion.server';
import { saldoMovimientos } from './saldo.server';
import { trabajosDeOrden } from '#lib/modulos/fabricacion/fabricacion.server.ts';

export type TipoMovimientoInsumo = 'ingreso' | 'consumo' | 'ajuste_entrada';

export { saldoMovimientos };

export async function obtenerSaldoInsumoTx(tx: Tx, insumoId: number, depositoId?: number) {
	const [resultado] = await tx
		.select({
			saldo: saldoMovimientos
		})
		.from(movimientos_insumos)
		.where(
			and(
				eq(movimientos_insumos.insumo_id, insumoId),
				depositoId ? eq(movimientos_insumos.deposito_id, depositoId) : undefined
			)
		);
	return Number(resultado?.saldo ?? 0);
}

export async function depositoPredeterminadoTx(tx: Tx) {
	const buscar = async () => {
		const [deposito] = await tx
			.select({ id: depositos.id })
			.from(depositos)
			.where(eq(depositos.predeterminado, true))
			.limit(1);
		return deposito?.id;
	};
	const existente = await buscar();
	if (existente) return existente;
	if ((await limiteDeSede(tx)) !== null) {
		const propios = await tx
			.select({ id: depositos.id })
			.from(depositos)
			.where(eq(depositos.activo, true))
			.limit(2);
		if (propios.length === 1) return propios[0].id;
		error(400, propios.length ? 'Elegí el depósito' : 'Tu sede no tiene un depósito activo');
	}
	await tx
		.insert(depositos)
		.values({ codigo: 'CENTRAL', nombre: 'Depósito central', predeterminado: true })
		.onConflictDoNothing();
	const creado = await buscar();
	if (!creado) error(400, 'Elegí un depósito predeterminado en Configuración > Depósitos');
	return creado;
}

export async function depositoActivoTx(tx: Tx, depositoId: number | undefined) {
	if (!depositoId) return depositoPredeterminadoTx(tx);
	const [deposito] = await tx
		.select({ id: depositos.id })
		.from(depositos)
		.where(and(eq(depositos.id, depositoId), eq(depositos.activo, true)))
		.limit(1);
	if (!deposito) error(400, 'Elegí un depósito activo');
	return deposito.id;
}

async function bloquearInsumoTx(tx: Tx, insumoId: number, { admiteInactivo = false } = {}) {
	const [insumo] = await tx
		.select({
			id: insumos.id,
			codigo: insumos.codigo,
			activo: insumos.activo,
			controla_stock: controlaStockInsumo
		})
		.from(insumos)
		.where(eq(insumos.id, insumoId))
		.for('update')
		.limit(1);
	if (!insumo || !(insumo.activo || admiteInactivo)) error(404, 'Insumo no encontrado o inactivo');
	return insumo;
}

export async function registrarMovimientoInsumoTx(
	tx: Tx,
	movimiento: {
		insumo_id: number;
		tipo: TipoMovimientoInsumo;
		fuente?: 'manual' | 'receta';
		cantidad: number;
		orden_fabricacion_id?: number;
		orden_entrega_id?: number;
		empleado_id: number;
		usuario_id: number;
		lote_id?: number;
		deposito_id?: number;
		motivo: string;
	}
) {
	const insumo = await bloquearInsumoTx(tx, movimiento.insumo_id, {
		admiteInactivo: movimiento.tipo === 'ajuste_entrada'
	});
	const deposito_id = await depositoActivoTx(tx, movimiento.deposito_id);
	if (!insumo.controla_stock && movimiento.tipo === 'ingreso') {
		error(400, `${insumo.codigo} no lleva stock: solo se registran horas o consumos`);
	}

	if (movimiento.tipo === 'consumo' && insumo.controla_stock) {
		const saldo = await obtenerSaldoInsumoTx(tx, movimiento.insumo_id, deposito_id);
		if (!hayStockSuficiente(saldo, movimiento.cantidad)) {
			error(
				400,
				`Stock insuficiente para ${insumo.codigo}. Disponible: ${saldo}, solicitado: ${movimiento.cantidad}`
			);
		}
	}

	const insercion = tx.insert(movimientos_insumos).values({ ...movimiento, deposito_id });
	const [registrado] =
		movimiento.fuente === 'receta'
			? await insercion.onConflictDoNothing().returning({ id: movimientos_insumos.id })
			: await insercion.returning({ id: movimientos_insumos.id });
	if (!registrado && movimiento.fuente === 'receta') {
		error(400, 'La receta de esta orden ya fue consumida');
	}
	if (insumo.controla_stock) await avisarReposicionTx(tx, insumo.id, [deposito_id]);
	return registrado;
}

export async function transferirInsumoTx(
	tx: Tx,
	transferencia: {
		insumo_id: number;
		origen_id: number;
		destino_id: number;
		cantidad: number;
		empleado_id: number;
		usuario_id: number;
		motivo: string;
	}
) {
	if (transferencia.origen_id === transferencia.destino_id) {
		error(400, 'El depósito de origen y el de destino tienen que ser distintos');
	}
	const insumo = await bloquearInsumoTx(tx, transferencia.insumo_id);
	if (!insumo.controla_stock) error(400, `${insumo.codigo} no lleva stock`);
	const origen = await depositoActivoTx(tx, transferencia.origen_id);
	const destino = await depositoActivoTx(tx, transferencia.destino_id);
	const saldo = await obtenerSaldoInsumoTx(tx, insumo.id, origen);
	if (!hayStockSuficiente(saldo, transferencia.cantidad)) {
		error(
			400,
			`Stock insuficiente de ${insumo.codigo} en el depósito de origen. Disponible: ${saldo}, solicitado: ${transferencia.cantidad}`
		);
	}
	const transferencia_id = randomUUID();
	const comun = {
		insumo_id: insumo.id,
		cantidad: transferencia.cantidad,
		empleado_id: transferencia.empleado_id,
		usuario_id: transferencia.usuario_id,
		motivo: transferencia.motivo,
		transferencia_id
	};
	await tx.insert(movimientos_insumos).values([
		{ ...comun, tipo: 'transferencia_salida', deposito_id: origen },
		{ ...comun, tipo: 'transferencia_entrada', deposito_id: destino }
	]);
	await avisarReposicionTx(tx, insumo.id, [origen, destino]);
	return transferencia_id;
}

export async function obtenerInsumosRequeridosOrdenTx(tx: Tx, ordenId: number) {
	const trabajos = await trabajosDeOrden(ordenId, tx);
	if (!trabajos.length) error(404, 'Orden de fabricación no encontrada');

	const cantidades = new Map<number, number>();
	const acumularProducto = async (
		productoId: number,
		multiplicador: number,
		visitados: Set<number>
	) => {
		if (visitados.has(productoId)) error(400, 'La receta contiene un ciclo de productos');
		const siguientes = new Set(visitados).add(productoId);
		const [materiales, componentes] = await secuencial(
			() =>
				tx
					.select({ insumo_id: producto_insumos.insumo_id, cantidad: producto_insumos.cantidad })
					.from(producto_insumos)
					.where(eq(producto_insumos.producto_id, productoId)),
			() =>
				tx
					.select({
						producto_id: producto_componentes.componente_id,
						cantidad: producto_componentes.cantidad
					})
					.from(producto_componentes)
					.where(eq(producto_componentes.producto_id, productoId))
		);

		for (const material of materiales) {
			cantidades.set(
				material.insumo_id,
				(cantidades.get(material.insumo_id) ?? 0) + material.cantidad * multiplicador
			);
		}
		for (const componente of componentes) {
			await acumularProducto(
				componente.producto_id,
				componente.cantidad * multiplicador,
				siguientes
			);
		}
	};

	let conReceta = false;
	for (const trabajo of trabajos) {
		const snapshot = Array.isArray(trabajo.insumos_snapshot)
			? (trabajo.insumos_snapshot as MaterialSnapshot[])
			: [];
		if (snapshot.length) {
			conReceta = true;
			for (const material of snapshot) {
				if (material.insumo_id) {
					cantidades.set(
						material.insumo_id,
						(cantidades.get(material.insumo_id) ?? 0) + material.cantidad * trabajo.cantidad
					);
				} else if (material.producto_id) {
					await acumularProducto(
						material.producto_id,
						material.cantidad * trabajo.cantidad,
						new Set()
					);
				}
			}
		} else if (trabajo.producto_id) {
			conReceta = true;
			await acumularProducto(trabajo.producto_id, trabajo.cantidad, new Set());
		}
	}
	if (!conReceta) error(400, 'Esta orden no tiene una receta de insumos para consumir');

	const requeridos = Array.from(cantidades, ([insumo_id, cantidad]) => ({
		insumo_id,
		cantidad
	})).filter((item) => item.cantidad > 0);
	if (!requeridos.length) error(400, 'La receta no tiene insumos para consumir');
	return requeridos.sort((a, b) => a.insumo_id - b.insumo_id);
}

export async function verificarEmpleadoActivo(tx: Tx, empleadoId: number) {
	const [empleado] = await tx
		.select({ id: empleados.id })
		.from(empleados)
		.where(and(eq(empleados.id, empleadoId), eq(empleados.activo, true)))
		.limit(1);
	return empleado;
}

export async function exigirEmpleadoActivoTx(tx: Tx, empleadoId: number) {
	if (!(await verificarEmpleadoActivo(tx, empleadoId))) {
		error(400, 'Seleccioná un empleado activo');
	}
}

export async function consumidoPorInsumoOrdenTx(tx: Tx, ordenId: number) {
	const filas = await tx
		.select({
			insumo_id: movimientos_insumos.insumo_id,
			cantidad: sql<number>`coalesce(sum(${movimientos_insumos.cantidad}), 0)`.mapWith(Number)
		})
		.from(movimientos_insumos)
		.where(
			and(
				eq(movimientos_insumos.orden_fabricacion_id, ordenId),
				eq(movimientos_insumos.tipo, 'consumo')
			)
		)
		.groupBy(movimientos_insumos.insumo_id);
	return new Map(filas.map((fila) => [fila.insumo_id, fila.cantidad]));
}
