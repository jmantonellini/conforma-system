import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	cotizaciones,
	insumos,
	lineas_cotizacion,
	lineas_pedido,
	pedido_insumos,
	pedidos,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import { estadoPorSlug, registrarCambioEstado, type Tx } from '#lib/server/estados.ts';
import { siguienteNumero } from '#lib/server/db/numeracion.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';

export async function bloquearCotizacion(tx: Tx, id: number) {
	const [cotizacion] = await tx
		.select()
		.from(cotizaciones)
		.where(eq(cotizaciones.id, id))
		.for('update')
		.limit(1);
	if (!cotizacion) error(404, 'Cotización no encontrada');
	return cotizacion;
}

export async function convertirEnPedido(tx: Tx, cotizacionId: number, usuarioId: number) {
	const aprobada = await estadoPorSlug('cotizacion', 'aprobada', tx);
	const pendiente = await estadoPorSlug('pedido', 'pendiente', tx);
	const cotizacion = await bloquearCotizacion(tx, cotizacionId);
	if (cotizacion.pedido_id) error(409, 'Esta cotización ya tiene un pedido generado');
	if (cotizacion.estado_id !== aprobada.id) {
		error(409, 'La cotización debe estar Aprobada para generar el pedido');
	}

	const lineas = await tx
		.select({ linea: lineas_cotizacion, unidad_insumo: unidadInsumo })
		.from(lineas_cotizacion)
		.leftJoin(insumos, eq(lineas_cotizacion.insumo_id, insumos.id))
		.where(eq(lineas_cotizacion.cotizacion_id, cotizacionId))
		.orderBy(lineas_cotizacion.orden_linea);
	const productivas = lineas.filter(({ linea }) => linea.visible_cliente && !linea.insumo_id);
	const deInsumos = lineas.filter(({ linea }) => linea.insumo_id && !linea.producto_id);
	if (!productivas.some(({ linea }) => !linea.es_flete_recepcion))
		error(400, 'La cotización no tiene líneas visibles para producir');

	const precioTotal =
		cotizacion.precio_total ??
		redondearPrecio(productivas.reduce((suma, { linea }) => suma + (linea.subtotal ?? 0), 0));
	const [pedido] = await tx
		.insert(pedidos)
		.values({
			numero_pedido: await siguienteNumero(tx, pedidos.numero_pedido, 'P'),
			contacto_id: cotizacion.contacto_id,
			contacto_distribuidor_id: cotizacion.contacto_distribuidor_id,
			fecha_pedido: new Date(),
			estado_id: pendiente.id,
			precio_total: precioTotal,
			moneda: cotizacion.moneda,
			tipo_cambio: cotizacion.tipo_cambio,
			tipo_trabajo: cotizacion.tipo_trabajo,
			creado_por: usuarioId,
			observaciones: [
				`Generado desde cotización ${cotizacion.numero_cotizacion}.`,
				cotizacion.observaciones
			]
				.filter(Boolean)
				.join(' ')
		})
		.returning({ id: pedidos.id });

	await tx.insert(lineas_pedido).values(
		productivas.map(({ linea }) => ({
			pedido_id: pedido.id,
			producto_id: linea.producto_id,
			es_personalizado: linea.es_personalizado,
			descripcion_personalizada: linea.es_personalizado ? linea.descripcion : null,
			cantidad: linea.cantidad,
			precio_unitario: redondearPrecio(linea.precio_unitario),
			precio_lista_unitario: linea.precio_lista_unitario,
			margen_porcentaje: linea.margen_porcentaje,
			costo_materiales: linea.costo_materiales,
			insumos_snapshot: linea.insumos_snapshot,
			orden_linea: linea.orden_linea,
			es_flete_recepcion: linea.es_flete_recepcion
		}))
	);
	if (deInsumos.length) {
		await tx.insert(pedido_insumos).values(
			deInsumos.map(({ linea, unidad_insumo }) => ({
				pedido_id: pedido.id,
				insumo_id: linea.insumo_id!,
				cantidad: linea.cantidad,
				unidad: unidad_insumo ?? 'unidad',
				costo_unitario: linea.costo_materiales,
				precio_lista_unitario: linea.precio_lista_unitario,
				precio_unitario: linea.visible_cliente ? linea.precio_unitario : 0,
				cotizacion_linea_id: linea.id,
				observaciones: `Insumo agregado desde la cotización ${cotizacion.numero_cotizacion}`
			}))
		);
	}

	await tx
		.update(cotizaciones)
		.set({ pedido_id: pedido.id })
		.where(eq(cotizaciones.id, cotizacionId));
	await registrarCambioEstado(tx, {
		flujo: 'pedido',
		entidadId: pedido.id,
		usuarioId: usuarioId,
		anteriorId: null,
		nuevoId: pendiente.id,
		comentario: `Pedido generado desde la cotización ${cotizacion.numero_cotizacion}`
	});
	return pedido.id;
}
