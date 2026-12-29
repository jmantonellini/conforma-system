import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { lotes_consumo, ordenes_fabricacion } from '#lib/server/db/schema/index.ts';
import { registrarMovimientoInsumoTx, verificarEmpleadoActivo } from './inventario.server';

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

	if (!(await verificarEmpleadoActivo(tx, empleado_id))) {
		error(400, 'Seleccioná un empleado activo');
	}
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
