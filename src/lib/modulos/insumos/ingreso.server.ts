import { error } from '@sveltejs/kit';
import { inArray } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { insumo_presentaciones } from '#lib/server/db/schema/index.ts';
import { exigirEmpleadoActivoTx, registrarMovimientoInsumoTx } from './inventario.server';
import { enUnidadBase, textoPresentacion } from './presentaciones';

export async function registrarLoteIngresoTx(
	tx: Tx,
	{
		empleado_id,
		deposito_id,
		motivo,
		items,
		usuarioId
	}: {
		empleado_id: number;
		deposito_id?: number;
		motivo: string;
		items: { insumo_id: number; presentacion_id?: number; cantidad: number }[];
		usuarioId: number;
	}
) {
	const presentacionIds = items.flatMap((item) => item.presentacion_id ?? []);
	const presentaciones = presentacionIds.length
		? await tx
				.select()
				.from(insumo_presentaciones)
				.where(inArray(insumo_presentaciones.id, presentacionIds))
		: [];
	const agrupados = new Map<number, { cantidad: number; detalle: string[] }>();
	for (const item of items) {
		const presentacion = presentaciones.find((p) => p.id === item.presentacion_id);
		if (
			item.presentacion_id &&
			(!presentacion?.activo || presentacion.insumo_id !== item.insumo_id)
		) {
			error(400, 'Hay una presentación que ya no está disponible');
		}
		const grupo = agrupados.get(item.insumo_id) ?? { cantidad: 0, detalle: [] };
		grupo.cantidad += enUnidadBase(item.cantidad, presentacion?.factor ?? 1);
		if (presentacion) grupo.detalle.push(textoPresentacion(item.cantidad, presentacion.nombre));
		agrupados.set(item.insumo_id, grupo);
	}

	await exigirEmpleadoActivoTx(tx, empleado_id);
	for (const [insumo_id, { cantidad, detalle }] of agrupados) {
		await registrarMovimientoInsumoTx(tx, {
			insumo_id,
			tipo: 'ingreso',
			cantidad,
			empleado_id,
			deposito_id,
			usuario_id: usuarioId,
			motivo: [motivo, ...detalle].join(' · ')
		});
	}
	return { cantidad: agrupados.size };
}
