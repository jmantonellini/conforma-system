import { error } from '@sveltejs/kit';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import {
	depositos,
	empleados,
	insumo_presentaciones,
	insumos,
	orden_compra_lineas,
	ordenes_compra,
	proveedores
} from '#lib/server/db/schema/index.ts';
import { depositoPredeterminadoTx } from '#lib/modulos/insumos/inventario.server.ts';
import { convertirPrecio } from '#lib/modulos/insumos/presentaciones.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { limiteDeSede } from '#lib/server/db/sede.ts';
import { siguienteCorrelativo } from '#lib/server/db/numeracion.ts';
import type { AccionOrdenCompra, DatosOrdenCompra } from './compras.schema';
import { ESTADOS_EDITABLES } from './tipos';

export async function guardarOrdenCompraTx(
	tx: Tx,
	data: DatosOrdenCompra,
	{
		usuarioId,
		veImportes,
		dolarVenta
	}: { usuarioId: number; veImportes: boolean; dolarVenta?: number }
) {
	const anteriores = data.id
		? await tx
				.select({
					id: orden_compra_lineas.id,
					presentacion_id: orden_compra_lineas.presentacion_id,
					factor: orden_compra_lineas.factor,
					precio_unitario: orden_compra_lineas.precio_unitario
				})
				.from(orden_compra_lineas)
				.where(eq(orden_compra_lineas.orden_compra_id, data.id))
		: [];
	if (data.id) {
		const [actual] = await tx
			.select({ estado: ordenes_compra.estado })
			.from(ordenes_compra)
			.where(eq(ordenes_compra.id, data.id))
			.for('update');
		if (!actual) error(404, 'Orden de compra no encontrada');
		if (!ESTADOS_EDITABLES.includes(actual.estado)) {
			error(400, 'Solo se editan órdenes en borrador o enviadas sin recepciones');
		}
	}
	if (data.deposito_id) {
		const [deposito] = await tx
			.select({ id: depositos.id })
			.from(depositos)
			.where(eq(depositos.id, data.deposito_id))
			.limit(1);
		if (!deposito) error(400, 'Elegí otro depósito');
	}
	const insumosUsados = data.lineas.flatMap((l) => (l.insumo_id ? [l.insumo_id] : []));
	const costos = insumosUsados.length
		? await tx
				.select({
					id: insumos.id,
					costo: insumos.costo_unitario,
					flete: insumos.flete_porcentaje
				})
				.from(insumos)
				.where(inArray(insumos.id, insumosUsados))
		: [];
	if (costos.length !== new Set(insumosUsados).size) error(400, 'Hay un insumo que ya no existe');

	const presentacionIds = data.lineas.flatMap((l) => l.presentacion_id ?? []);
	const presentaciones = presentacionIds.length
		? await tx
				.select()
				.from(insumo_presentaciones)
				.where(inArray(insumo_presentaciones.id, presentacionIds))
		: [];
	const presentacionDe = (linea: (typeof data.lineas)[number]) => {
		if (!linea.presentacion_id) return null;
		const presentacion = presentaciones.find((p) => p.id === linea.presentacion_id);
		const yaEstaba = anteriores.some((a) => a.presentacion_id === linea.presentacion_id);
		if (
			!presentacion ||
			presentacion.insumo_id !== linea.insumo_id ||
			!(presentacion.activo || yaEstaba)
		) {
			error(400, `Elegí otra presentación para ${linea.descripcion}`);
		}
		return presentacion;
	};

	const precio = (linea: (typeof data.lineas)[number], factor: number) => {
		if (veImportes) return linea.precio_unitario;
		const previo = anteriores.find((a) => a.id === linea.id);
		if (previo) return (previo.precio_unitario / previo.factor) * factor;
		const insumo = costos.find((c) => c.id === linea.insumo_id);
		if (!insumo) return 0;
		const base = insumo.costo / (1 + insumo.flete / 100);
		return (convertirPrecio(base, 'USD', data.moneda, dolarVenta) ?? 0) * factor;
	};
	const lineas = data.lineas.map((linea, posicion) => {
		const presentacion = presentacionDe(linea);
		const factor = presentacion?.factor ?? 1;
		return {
			posicion,
			insumo_id: linea.insumo_id ?? null,
			presentacion_id: presentacion?.id ?? null,
			factor,
			descripcion: linea.descripcion,
			codigo_proveedor: linea.codigo_proveedor || null,
			unidad: presentacion?.nombre ?? (linea.unidad || null),
			cantidad: linea.cantidad,
			precio_unitario: precio(linea, factor)
		};
	});
	const total = redondearPrecio(lineas.reduce((s, l) => s + l.cantidad * l.precio_unitario, 0));
	await exigirExistentes(tx, proveedores, data.proveedor_id, 'Proveedor no encontrado');
	await exigirExistentes(tx, empleados, data.responsable_id, 'Responsable no encontrado');
	const sinDeposito = !data.id && !data.deposito_id && (await limiteDeSede(tx)) !== null;
	const deposito_id = sinDeposito ? await depositoPredeterminadoTx(tx) : data.deposito_id;
	const cabecera = {
		proveedor_id: data.proveedor_id,
		fecha: fechaDesdeInput(data.fecha),
		fecha_entrega: data.fecha_entrega ? fechaDesdeInput(data.fecha_entrega) : null,
		moneda: data.moneda,
		responsable_id: data.responsable_id ?? null,
		condiciones: data.condiciones || null,
		lugar_entrega: data.lugar_entrega || null,
		...(deposito_id ? { deposito_id } : {}),
		observaciones: data.observaciones || null,
		total
	};

	let ordenId = data.id;
	if (ordenId) {
		await tx.update(ordenes_compra).set(cabecera).where(eq(ordenes_compra.id, ordenId));
		await tx.delete(orden_compra_lineas).where(eq(orden_compra_lineas.orden_compra_id, ordenId));
	} else {
		const numero = await siguienteCorrelativo(tx, 'ordenes_compra');
		const [creada] = await tx
			.insert(ordenes_compra)
			.values({ ...cabecera, numero, creada_por: usuarioId })
			.returning({ id: ordenes_compra.id });
		ordenId = creada.id;
	}
	await tx
		.insert(orden_compra_lineas)
		.values(lineas.map((linea) => ({ ...linea, orden_compra_id: ordenId! })));
	return ordenId!;
}

export async function cambiarEstadoOrdenCompraTx(
	tx: Tx,
	ordenId: number,
	accion: AccionOrdenCompra
) {
	const [orden] = await tx
		.select({ estado: ordenes_compra.estado })
		.from(ordenes_compra)
		.where(eq(ordenes_compra.id, ordenId))
		.for('update');
	if (!orden) error(404, 'Orden de compra no encontrada');
	const [{ recibido }] = await tx
		.select({
			recibido: sql<number>`coalesce(sum(${orden_compra_lineas.cantidad_recibida}), 0)`.mapWith(
				Number
			)
		})
		.from(orden_compra_lineas)
		.where(eq(orden_compra_lineas.orden_compra_id, ordenId));

	const cambios = {
		enviar: () => {
			if (orden.estado !== 'borrador') error(400, 'La orden ya fue enviada');
			return { estado: 'enviada' as const, enviada_at: new Date() };
		},
		cancelar: () => {
			if (!['borrador', 'enviada'].includes(orden.estado) || recibido > 0) {
				error(400, 'No se puede cancelar una orden con mercadería recibida: cerrala');
			}
			return { estado: 'cancelada' as const };
		},
		cerrar: () => {
			if (orden.estado !== 'parcial') error(400, 'Solo se cierran órdenes recibidas en parte');
			return { estado: 'recibida' as const };
		},
		reabrir: () => {
			if (orden.estado !== 'cancelada') error(400, 'Solo se reabren órdenes canceladas');
			return { estado: 'borrador' as const, enviada_at: null };
		}
	};
	await tx.update(ordenes_compra).set(cambios[accion]()).where(eq(ordenes_compra.id, ordenId));
}

export async function eliminarOrdenCompraTx(tx: Tx, ordenId: number) {
	const [borrada] = await tx
		.delete(ordenes_compra)
		.where(and(eq(ordenes_compra.id, ordenId), eq(ordenes_compra.estado, 'borrador')))
		.returning({ id: ordenes_compra.id });
	if (!borrada) error(400, 'Solo se eliminan órdenes en borrador; las demás se cancelan');
}
