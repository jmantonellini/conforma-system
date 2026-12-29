import { error } from '@sveltejs/kit';
import { desc, eq, sql } from 'drizzle-orm';
import { secuencial } from '#lib/server/db/index.ts';
import {
	contactos,
	cotizaciones,
	empleados,
	estados,
	insumos,
	lineas_cotizacion,
	lineas_pedido,
	notas_cotizacion,
	ordenes_fabricacion,
	unidadInsumo,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { ocultar } from '#lib/server/auth/permissions.ts';
import { historialAuditoria } from '#lib/server/auditoria.ts';
import { historialEstados, transicionesDesde, type Ejecutor } from '#lib/server/estados.ts';
import { listarAdjuntosRelacionados } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import type { MaterialSnapshot } from './tipos';

export async function detalleCotizacion(tx: Ejecutor, id: number, veImportes: boolean) {
	const [cotizacion] = await tx
		.select({
			id: cotizaciones.id,
			numero_cotizacion: cotizaciones.numero_cotizacion,
			canal: cotizaciones.canal,
			tipo_trabajo: cotizaciones.tipo_trabajo,
			descripcion: cotizaciones.descripcion,
			observaciones: cotizaciones.observaciones,
			precio_total: cotizaciones.precio_total,
			moneda: cotizaciones.moneda,
			tipo_cambio: cotizaciones.tipo_cambio,
			descuento_global_porcentaje: cotizaciones.descuento_global_porcentaje,
			incluir_iva: cotizaciones.incluir_iva,
			condiciones_pago: cotizaciones.condiciones_pago,
			validez_dias: cotizaciones.validez_dias,
			fecha_envio: cotizaciones.fecha_envio,
			created_at: cotizaciones.created_at,
			pedido_id: cotizaciones.pedido_id,
			cliente: {
				id: contactos.id,
				nombre: contactos.nombre,
				apellido: contactos.apellido,
				razon_social: contactos.razon_social,
				telefono: contactos.telefono,
				email: contactos.email
			},
			estado: {
				id: cotizaciones.estado_id,
				nombre: estados.nombre,
				color: estados.color,
				slug: estados.slug
			},
			asignado: {
				id: empleados.id,
				nombre: empleados.nombre,
				apellido: empleados.apellido
			},
			creada_por: usuarios.username
		})
		.from(cotizaciones)
		.leftJoin(contactos, eq(cotizaciones.contacto_id, contactos.id))
		.leftJoin(estados, eq(cotizaciones.estado_id, estados.id))
		.leftJoin(empleados, eq(cotizaciones.asignada_a, empleados.id))
		.leftJoin(usuarios, eq(cotizaciones.creada_por, usuarios.id))
		.where(eq(cotizaciones.id, id))
		.limit(1);

	if (!cotizacion) error(404, 'Cotización no encontrada');

	const [transiciones, lineasRaw, ordenes] = await secuencial(
		() => transicionesDesde(cotizacion.estado.id),
		() =>
			tx
				.select({
					id: lineas_cotizacion.id,
					producto_id: lineas_cotizacion.producto_id,
					insumo_id: lineas_cotizacion.insumo_id,
					insumo_unidad: unidadInsumo,
					visible_cliente: lineas_cotizacion.visible_cliente,
					descripcion: lineas_cotizacion.descripcion,
					cantidad: lineas_cotizacion.cantidad,
					precio_unitario: lineas_cotizacion.precio_unitario,
					precio_lista_unitario: lineas_cotizacion.precio_lista_unitario,
					costo_materiales: lineas_cotizacion.costo_materiales,
					insumos_snapshot: lineas_cotizacion.insumos_snapshot
				})
				.from(lineas_cotizacion)
				.leftJoin(insumos, eq(lineas_cotizacion.insumo_id, insumos.id))
				.where(eq(lineas_cotizacion.cotizacion_id, id))
				.orderBy(lineas_cotizacion.orden_linea),
		async () =>
			cotizacion.pedido_id
				? tx
						.select({ id: ordenes_fabricacion.id })
						.from(ordenes_fabricacion)
						.innerJoin(lineas_pedido, eq(ordenes_fabricacion.linea_pedido_id, lineas_pedido.id))
						.where(eq(lineas_pedido.pedido_id, cotizacion.pedido_id))
						.orderBy(ordenes_fabricacion.id)
				: []
	);
	const adjuntos = await listarAdjuntosRelacionados({
		cotizacionId: id,
		pedidoId: cotizacion.pedido_id,
		ordenIds: ordenes.map((orden) => orden.id)
	});

	const lineas = lineasRaw.map((fila) => {
		const linea = { ...fila, insumos_snapshot: fila.insumos_snapshot as MaterialSnapshot[] | null };
		return veImportes
			? linea
			: ocultar(linea, [
					'precio_unitario',
					'precio_lista_unitario',
					'costo_materiales',
					'insumos_snapshot'
				]);
	});

	return {
		cotizacion: {
			...(veImportes
				? cotizacion
				: ocultar(cotizacion, ['precio_total', 'descuento_global_porcentaje'])),
			transiciones,
			navegacion: {
				pedido_id: cotizacion.pedido_id,
				orden_fabricacion_id: ordenes.length === 1 ? ordenes[0].id : null
			}
		},
		lineas,
		adjuntos
	};
}

export async function historialCotizacion(cotizacionId: number) {
	const [cambios, auditoria] = await Promise.all([
		historialEstados('cotizacion', [cotizacionId]),
		historialAuditoria('cotizacion', [cotizacionId])
	]);
	return [
		...cambios.map((cambio) => ({ ...cambio, titulo: undefined as string | undefined })),
		...auditoria.map((registro) => ({
			id: -registro.id,
			entidad_id: registro.entidad_id,
			estado_anterior: null,
			estado_nuevo: null,
			comentario: registro.detalle,
			fecha: registro.fecha,
			empleado: registro.empleado,
			titulo: registro.titulo as string | undefined
		}))
	].sort((a, b) => (b.fecha?.getTime() ?? 0) - (a.fecha?.getTime() ?? 0));
}

export function notasCotizacion(tx: Ejecutor, cotizacionId: number) {
	return tx
		.select({
			id: notas_cotizacion.id,
			contenido: notas_cotizacion.contenido,
			fecha: notas_cotizacion.created_at,
			autor: sql<string>`coalesce(nullif(concat_ws(' ', ${empleados.nombre}, ${empleados.apellido}), ''), 'Usuario')`
		})
		.from(notas_cotizacion)
		.leftJoin(usuarios, eq(notas_cotizacion.usuario_id, usuarios.id))
		.leftJoin(empleados, eq(usuarios.empleado_id, empleados.id))
		.where(eq(notas_cotizacion.cotizacion_id, cotizacionId))
		.orderBy(desc(notas_cotizacion.created_at));
}
