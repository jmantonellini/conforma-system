import { error } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import {
	controlaStockInsumo,
	insumos,
	orden_compra_lineas,
	ordenes_compra,
	recepcion_compra_lineas,
	recepciones_compra
} from '#lib/server/db/schema/index.ts';
import {
	costoDesdeCompra,
	enUnidadBase,
	textoPresentacion
} from '#lib/modulos/insumos/presentaciones.ts';
import { registrarCompraProveedorTx } from '#lib/modulos/insumos/proveedores.server.ts';
import {
	registrarMovimientoInsumoTx,
	verificarEmpleadoActivo
} from '#lib/modulos/insumos/inventario.server.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { actualizarEstadoPorRecepcionTx } from './compras.server';
import type { DatosRecepcionCompra } from './compras.schema';
import { formatearOrdenCompra } from './tipos';

export async function registrarRecepcionTx(tx: Tx, data: DatosRecepcionCompra, usuarioId: number) {
	const recibidas = data.lineas.filter((linea) => linea.cantidad > 0);
	if (!recibidas.length) error(400, 'Indicá cuánto llegó de al menos un renglón');

	const [orden] = await tx
		.select({
			numero: ordenes_compra.numero,
			estado: ordenes_compra.estado,
			moneda: ordenes_compra.moneda,
			proveedor_id: ordenes_compra.proveedor_id
		})
		.from(ordenes_compra)
		.where(eq(ordenes_compra.id, data.orden_id))
		.for('update');
	if (!orden) error(404, 'Orden de compra no encontrada');
	if (!['enviada', 'parcial', 'borrador'].includes(orden.estado)) {
		error(400, 'La orden no está abierta para recibir mercadería');
	}
	if (!(await verificarEmpleadoActivo(tx, data.recibio_id))) {
		error(400, 'Elegí un empleado activo');
	}
	if (data.actualizar_costos && orden.moneda === 'ARS' && !data.tipo_cambio) {
		error(400, 'Indicá el tipo de cambio para pasar los costos a dólares');
	}
	const lineas = await tx
		.select({
			id: orden_compra_lineas.id,
			insumo_id: orden_compra_lineas.insumo_id,
			presentacion_id: orden_compra_lineas.presentacion_id,
			unidad: orden_compra_lineas.unidad,
			codigo_proveedor: orden_compra_lineas.codigo_proveedor,
			factor: orden_compra_lineas.factor,
			flete: insumos.flete_porcentaje,
			precio_unitario: orden_compra_lineas.precio_unitario,
			controla_stock: sql<boolean>`coalesce(${controlaStockInsumo}, false)`
		})
		.from(orden_compra_lineas)
		.leftJoin(insumos, eq(insumos.id, orden_compra_lineas.insumo_id))
		.where(eq(orden_compra_lineas.orden_compra_id, data.orden_id));

	const [recepcion] = await tx
		.insert(recepciones_compra)
		.values({
			orden_compra_id: data.orden_id,
			fecha: fechaDesdeInput(data.fecha),
			remito: data.remito || null,
			observaciones: data.observaciones || null,
			recibio_id: data.recibio_id,
			usuario_id: usuarioId
		})
		.returning({ id: recepciones_compra.id });
	const motivo = `Recepción ${formatearOrdenCompra(orden.numero)}${data.remito ? ` · remito ${data.remito}` : ''}`;

	for (const recibida of recibidas) {
		const linea = lineas.find((l) => l.id === recibida.linea_id);
		if (!linea) error(400, 'Hay un renglón que no pertenece a la orden');
		const movimiento =
			linea.insumo_id && linea.controla_stock
				? await registrarMovimientoInsumoTx(tx, {
						insumo_id: linea.insumo_id,
						tipo: 'ingreso',
						cantidad: enUnidadBase(recibida.cantidad, linea.factor),
						empleado_id: data.recibio_id,
						usuario_id: usuarioId,
						deposito_id: data.deposito_id,
						motivo:
							linea.presentacion_id && linea.unidad
								? `${motivo} · ${textoPresentacion(recibida.cantidad, linea.unidad)}`
								: motivo
					})
				: null;
		await tx.insert(recepcion_compra_lineas).values({
			recepcion_id: recepcion.id,
			linea_id: linea.id,
			cantidad: recibida.cantidad,
			movimiento_id: movimiento?.id ?? null
		});
		await tx
			.update(orden_compra_lineas)
			.set({
				cantidad_recibida: sql`${orden_compra_lineas.cantidad_recibida} + ${recibida.cantidad}`
			})
			.where(eq(orden_compra_lineas.id, linea.id));
		if (linea.insumo_id) {
			await registrarCompraProveedorTx(tx, {
				insumo_id: linea.insumo_id,
				proveedor_id: orden.proveedor_id,
				codigo_proveedor: linea.codigo_proveedor,
				presentacion_id: linea.presentacion_id,
				precio_base: linea.precio_unitario / linea.factor,
				moneda: orden.moneda,
				fecha: fechaDesdeInput(data.fecha)
			});
		}
		if (data.actualizar_costos && linea.insumo_id && linea.precio_unitario > 0) {
			const costo = costoDesdeCompra({
				precio: linea.precio_unitario,
				factor: linea.factor,
				moneda: orden.moneda,
				tipoCambio: data.tipo_cambio,
				flete: linea.flete ?? 0
			});
			if (costo !== null) {
				await tx
					.update(insumos)
					.set({ costo_unitario: costo })
					.where(eq(insumos.id, linea.insumo_id));
			}
		}
	}
	await actualizarEstadoPorRecepcionTx(tx, data.orden_id);
}
