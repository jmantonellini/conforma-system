import { error } from '@sveltejs/kit';
import { eq, inArray } from 'drizzle-orm';
import { secuencial, type Tx } from '#lib/server/db/index.ts';
import {
	controlaStockInsumo,
	insumos,
	lotes_consumo,
	nombreInsumo,
	ordenes_fabricacion,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import { saldosPorInsumo } from './insumos.server';
import {
	consumidoPorInsumoOrdenTx,
	exigirEmpleadoActivoTx,
	obtenerInsumosRequeridosOrdenTx,
	registrarMovimientoInsumoTx
} from './inventario.server';

export async function registrarLoteConsumoTx(
	tx: Tx,
	{
		empleado_id,
		orden_fabricacion_id,
		motivo: motivoFinal,
		items,
		usuarioId
	}: {
		empleado_id: number;
		orden_fabricacion_id?: number;
		motivo: string;
		items: { insumo_id: number; cantidad: number }[];
		usuarioId: number;
	}
) {
	const agrupados = new Map<number, number>();
	for (const item of items) {
		agrupados.set(item.insumo_id, (agrupados.get(item.insumo_id) ?? 0) + item.cantidad);
	}

	await exigirEmpleadoActivoTx(tx, empleado_id);
	if (orden_fabricacion_id) {
		const [orden] = await tx
			.select({ id: ordenes_fabricacion.id })
			.from(ordenes_fabricacion)
			.where(eq(ordenes_fabricacion.id, orden_fabricacion_id))
			.limit(1);
		if (!orden) error(404, 'Orden de fabricación no encontrada');
	}
	const [lote] = await tx
		.insert(lotes_consumo)
		.values({
			empleado_id,
			orden_fabricacion_id: orden_fabricacion_id ?? null,
			usuario_id: usuarioId,
			motivo: motivoFinal
		})
		.returning({ id: lotes_consumo.id });
	for (const [insumo_id, cantidad] of agrupados) {
		await registrarMovimientoInsumoTx(tx, {
			insumo_id,
			tipo: 'consumo',
			cantidad,
			orden_fabricacion_id,
			empleado_id,
			usuario_id: usuarioId,
			lote_id: lote.id,
			motivo: motivoFinal
		});
	}
	return { loteId: lote.id, cantidad: agrupados.size };
}

export async function pendientesRecetaTx(tx: Tx, ordenId: number) {
	const requeridos = await obtenerInsumosRequeridosOrdenTx(tx, ordenId).catch(() => []);
	const consumidos = await consumidoPorInsumoOrdenTx(tx, ordenId);
	if (!requeridos.length) return [];
	const ids = requeridos.map((item) => item.insumo_id);
	const [detalles, saldos] = await secuencial(
		() =>
			tx
				.select({
					id: insumos.id,
					codigo: insumos.codigo,
					nombre: nombreInsumo,
					unidad: unidadInsumo,
					controla_stock: controlaStockInsumo
				})
				.from(insumos)
				.where(inArray(insumos.id, ids)),
		() => saldosPorInsumo(tx, ids)
	);
	const detallePorId = new Map(detalles.map((detalle) => [detalle.id, detalle]));
	return requeridos.map((item) => {
		const consumido = consumidos.get(item.insumo_id) ?? 0;
		const detalle = detallePorId.get(item.insumo_id);
		return {
			insumo_id: item.insumo_id,
			codigo: detalle?.codigo ?? '',
			nombre: detalle?.nombre ?? 'Insumo',
			unidad: detalle?.unidad ?? '',
			requerido: item.cantidad,
			consumido,
			pendiente: Math.max(Number((item.cantidad - consumido).toFixed(4)), 0),
			controla_stock: detalle?.controla_stock ?? true,
			stock: saldos.get(item.insumo_id) ?? 0
		};
	});
}
