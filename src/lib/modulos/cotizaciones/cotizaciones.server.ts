import { error } from '@sveltejs/kit';
import type * as v from 'valibot';
import { and, eq, isNull } from 'drizzle-orm';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import {
	contactos,
	cotizaciones,
	empleados,
	lineas_cotizacion,
	notas_cotizacion,
	pedidos
} from '#lib/server/db/schema/index.ts';
import {
	calcularIva21,
	margenDeLinea,
	precioNetoCubreCosto,
	redondearPrecio
} from '#lib/utils/precios.ts';
import { factorDesdeUsd } from '#lib/utils/moneda.ts';
import { resolverLineaComercial } from '#lib/modulos/ventas/lineas.server.ts';
import { ETIQUETA_TIPO_TRABAJO, type TIPOS_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import {
	registrarCambioEstado,
	transicionPermitida,
	validarTransicion,
	type Ejecutor,
	type Tx
} from '#lib/server/estados.ts';
import { siguienteNumero } from '#lib/server/db/numeracion.ts';
import { es } from '#lib/modulos/cotizaciones/textos.ts';
import { CANALES_COTIZACION } from './canales';
import { condicionesPorDefecto } from './condiciones.server';
import { bloquearCotizacion } from './conversion.server';
import type { CotizacionSchema, LineaCotizacionSchema } from './cotizaciones.schema';

export async function agregarNota(
	tx: Tx,
	cotizacionId: number,
	usuarioId: number,
	contenido: string
) {
	const [cotizacion] = await tx
		.select({ id: cotizaciones.id })
		.from(cotizaciones)
		.where(eq(cotizaciones.id, cotizacionId));
	if (!cotizacion) error(404, 'Cotización no encontrada');
	await tx
		.insert(notas_cotizacion)
		.values({ cotizacion_id: cotizacionId, usuario_id: usuarioId, contenido });
}

export async function insertarCotizacion(
	tx: Tx,
	data: v.InferOutput<typeof CotizacionSchema>,
	contexto: {
		usuarioId: number;
		ingresadaId: number;
		asignadaId: number;
		tipoCambio: number | null;
	}
) {
	const { usuarioId, ingresadaId, asignadaId, tipoCambio } = contexto;
	const asignadaA = data.asignada_a || null;
	const avanza = !!asignadaA && (await transicionPermitida(tx, ingresadaId, asignadaId));
	await exigirExistentes(
		tx,
		contactos,
		[data.contacto_id, data.contacto_distribuidor_id || null],
		'Cliente no encontrado'
	);
	await exigirExistentes(tx, empleados, asignadaA, 'Empleado no encontrado');
	const [creada] = await tx
		.insert(cotizaciones)
		.values({
			numero_cotizacion: await siguienteNumero(tx, cotizaciones.numero_cotizacion, 'C'),
			contacto_id: data.contacto_id,
			contacto_distribuidor_id: data.contacto_distribuidor_id || null,
			canal: data.canal,
			tipo_trabajo: data.tipo_trabajo,
			descripcion: data.descripcion,
			observaciones: data.observaciones || null,
			asignada_a: asignadaA,
			estado_id: avanza ? asignadaId : ingresadaId,
			tipo_cambio: tipoCambio,
			condiciones_pago: await condicionesPorDefecto(),
			creada_por: usuarioId
		})
		.returning({ id: cotizaciones.id, numero: cotizaciones.numero_cotizacion });
	if (avanza) {
		await registrarAsignacion(tx, creada.id, usuarioId, ingresadaId, asignadaId);
	}
	return creada;
}

function registrarAsignacion(
	tx: Tx,
	cotizacionId: number,
	usuarioId: number,
	anteriorId: number,
	nuevoId: number
) {
	return registrarCambioEstado(tx, {
		flujo: 'cotizacion',
		entidadId: cotizacionId,
		usuarioId,
		anteriorId,
		nuevoId,
		comentario: es.cotizaciones.historial.asignada
	});
}

export async function asignar(
	tx: Tx,
	cotizacionId: number,
	empleadoId: number,
	usuarioId: number,
	asignadaId: number
) {
	const cotizacion = await bloquearCotizacion(tx, cotizacionId);
	await exigirExistentes(tx, empleados, empleadoId, 'Empleado no encontrado');
	const avanza =
		cotizacion.estado_id !== asignadaId &&
		(await transicionPermitida(tx, cotizacion.estado_id, asignadaId));

	await tx
		.update(cotizaciones)
		.set({ asignada_a: empleadoId, ...(avanza && { estado_id: asignadaId }) })
		.where(eq(cotizaciones.id, cotizacionId));
	if (avanza) {
		await registrarAsignacion(tx, cotizacionId, usuarioId, cotizacion.estado_id, asignadaId);
	}
	return cotizacion.numero_cotizacion;
}

export async function cotizar(
	tx: Tx,
	cotizacion_id: number,
	lineas: v.InferOutput<typeof LineaCotizacionSchema>[],
	totales: {
		validez_dias: number;
		precio_total?: number;
		descuento_global_porcentaje: number;
		incluir_iva: boolean;
		condiciones_pago?: string;
	}
) {
	const cotizacion = await bloquearCotizacion(tx, cotizacion_id);
	if (cotizacion.pedido_id) {
		error(409, 'No se puede modificar una cotización convertida en pedido');
	}
	const factor = factorDesdeUsd(cotizacion);
	const fletes = new Set(
		(
			await tx
				.select({ descripcion: lineas_cotizacion.descripcion })
				.from(lineas_cotizacion)
				.where(
					and(
						eq(lineas_cotizacion.cotizacion_id, cotizacion_id),
						eq(lineas_cotizacion.es_flete_recepcion, true)
					)
				)
		).map((fila) => fila.descripcion)
	);

	const filas = [];
	for (const [orden_linea, linea] of lineas.entries()) {
		const resuelta = await resolverLineaComercial(
			tx,
			{
				...linea,
				tipo: linea.producto_id
					? 'producto'
					: linea.insumo_id || linea.nuevo_insumo
						? 'insumo'
						: 'concepto'
			},
			'COT',
			factor
		);
		const costo = redondearPrecio(resuelta.costo_materiales);
		const precio = resuelta.precio_unitario;
		filas.push({
			cotizacion_id,
			producto_id: resuelta.producto_id,
			insumo_id: resuelta.insumo_id,
			es_personalizado: resuelta.es_personalizado,
			visible_cliente: resuelta.visible_cliente,
			descripcion: resuelta.descripcion,
			cantidad: linea.cantidad,
			precio_unitario: precio,
			precio_lista_unitario: resuelta.precio_lista_unitario,
			margen_porcentaje: resuelta.visible_cliente ? margenDeLinea(precio, costo) : 0,
			costo_materiales: costo,
			insumos_snapshot: resuelta.insumos_snapshot,
			orden_linea,
			es_flete_recepcion: resuelta.es_personalizado && fletes.has(resuelta.descripcion)
		});
	}

	const subtotal = redondearPrecio(
		filas
			.filter((fila) => fila.visible_cliente)
			.reduce((suma, fila) => suma + fila.cantidad * fila.precio_unitario, 0)
	);
	const costoTotal = redondearPrecio(
		filas.reduce((suma, fila) => suma + fila.cantidad * fila.costo_materiales, 0)
	);
	const base = redondearPrecio(subtotal * (1 - totales.descuento_global_porcentaje / 100));
	const precioTotal = redondearPrecio(
		totales.precio_total ?? base + (totales.incluir_iva ? calcularIva21(base) : 0)
	);
	const neto = totales.incluir_iva ? redondearPrecio(precioTotal / 1.21) : precioTotal;
	if (!precioNetoCubreCosto(neto, costoTotal)) {
		error(400, 'El neto de la cotización no cubre el costo total de los materiales');
	}

	await tx.delete(lineas_cotizacion).where(eq(lineas_cotizacion.cotizacion_id, cotizacion_id));
	await tx.insert(lineas_cotizacion).values(filas);
	await tx
		.update(cotizaciones)
		.set({
			precio_total: precioTotal,
			descuento_global_porcentaje: totales.descuento_global_porcentaje,
			incluir_iva: totales.incluir_iva,
			condiciones_pago: totales.condiciones_pago?.trim() || null,
			validez_dias: totales.validez_dias
		})
		.where(eq(cotizaciones.id, cotizacion_id));
}

export async function cambiarEstado(
	tx: Tx,
	cambio: { cotizacion_id: number; estado_destino_id: number; comentario?: string },
	usuarioId: number
) {
	const { cotizacion_id, estado_destino_id, comentario } = cambio;
	const cotizacion = await bloquearCotizacion(tx, cotizacion_id);
	if (cotizacion.pedido_id) {
		error(409, 'No se puede modificar una cotización que ya generó un pedido');
	}
	const destino = await validarTransicion(tx, cotizacion.estado_id, estado_destino_id);
	if (destino.slug === 'rechazada' && !comentario) error(400, 'Indicá el motivo del rechazo');

	const ahora = new Date();
	await tx
		.update(cotizaciones)
		.set({ estado_id: destino.id, ...(destino.slug === 'enviada' && { fecha_envio: ahora }) })
		.where(eq(cotizaciones.id, cotizacion_id));
	await registrarCambioEstado(tx, {
		flujo: 'cotizacion',
		entidadId: cotizacion_id,
		usuarioId,
		anteriorId: cotizacion.estado_id,
		nuevoId: destino.id,
		comentario,
		fecha: ahora
	});
	return { cotizacion, destino };
}

export async function nombreCliente(tx: Ejecutor, contactoId: number) {
	const [cliente] = await tx
		.select({ nombre: contactos.razon_social })
		.from(contactos)
		.where(eq(contactos.id, contactoId));
	return cliente?.nombre ?? null;
}

export async function borrarCotizacion(tx: Tx, cotizacionId: number) {
	const [eliminada] = await tx
		.delete(cotizaciones)
		.where(and(eq(cotizaciones.id, cotizacionId), isNull(cotizaciones.pedido_id)))
		.returning({ id: cotizaciones.id });
	if (!eliminada) error(409, 'No se puede eliminar: no existe o ya tiene un pedido generado');
}

export async function editarDatos(
	tx: Tx,
	datos: { id: number; canal: string; descripcion: string; observaciones: string | null },
	usuarioId: number
) {
	const { id, canal, descripcion, observaciones } = datos;
	const cotizacion = await bloquearCotizacion(tx, id);
	const notas = observaciones || null;
	const cambios = [
		cotizacion.canal !== canal &&
			`Canal: ${CANALES_COTIZACION[cotizacion.canal] ?? cotizacion.canal} → ${CANALES_COTIZACION[canal]}`,
		cotizacion.descripcion !== descripcion && 'Consulta actualizada',
		(cotizacion.observaciones || null) !== notas &&
			(notas ? 'Observaciones internas actualizadas' : 'Observaciones internas quitadas')
	].filter((cambio): cambio is string => Boolean(cambio));
	if (!cambios.length) return;
	await tx
		.update(cotizaciones)
		.set({ canal, descripcion, observaciones: notas, updated_at: new Date() })
		.where(eq(cotizaciones.id, id));
	await registrarAuditoria(tx, {
		entidad: 'cotizacion',
		entidadId: id,
		usuarioId,
		accion: 'edicion',
		detalle: cambios.join('\n')
	});
}

export async function cambiarTipoTrabajo(
	tx: Tx,
	id: number,
	tipo: (typeof TIPOS_TRABAJO)[number],
	usuarioId: number
) {
	const cotizacion = await bloquearCotizacion(tx, id);
	if (cotizacion.tipo_trabajo === tipo) return;
	await tx.update(cotizaciones).set({ tipo_trabajo: tipo }).where(eq(cotizaciones.id, id));
	if (cotizacion.pedido_id) {
		await tx
			.update(pedidos)
			.set({ tipo_trabajo: tipo })
			.where(eq(pedidos.id, cotizacion.pedido_id));
	}
	await registrarAuditoria(tx, {
		entidad: 'cotizacion',
		entidadId: id,
		usuarioId,
		accion: 'tipo_trabajo',
		detalle: `${ETIQUETA_TIPO_TRABAJO[cotizacion.tipo_trabajo]} → ${ETIQUETA_TIPO_TRABAJO[tipo]}`
	});
}
