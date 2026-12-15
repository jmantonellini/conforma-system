import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import {
	cotizaciones,
	estados,
	empleados,
	insumos,
	lineas_cotizacion,
	lineas_pedido,
	notas_cotizacion,
	ordenes_fabricacion,
	usuarios,
	contactos,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import { desc, eq, sql } from 'drizzle-orm';
import { ocultar, puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { historialAuditoria } from '#lib/server/auditoria.ts';
import { historialEstados, listarEstados, transicionesDesde } from '#lib/server/estados.ts';
import { listarAdjuntosRelacionados } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { ORDEN_COTIZACIONES, type MaterialSnapshot } from '#lib/modulos/cotizaciones/tipos.ts';
import { listarCotizaciones } from '#lib/modulos/cotizaciones/listado.server.ts';
import { direction } from '#lib/server/listados.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { TIPOS_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';

export const getCotizaciones = query(
	v.object({
		search: v.optional(v.string()),
		estados: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		asignadas: v.optional(v.array(v.pipe(v.number(), v.integer()))),
		sinAsignar: v.optional(v.boolean()),
		canales: v.optional(v.array(v.string())),
		tipos: v.optional(v.array(v.picklist(TIPOS_TRABAJO))),
		monedas: v.optional(v.array(v.picklist(MONEDAS))),
		fecha: v.optional(v.string()),
		sort: v.optional(v.picklist(ORDEN_COTIZACIONES)),
		direction,
		page: v.optional(v.pipe(v.number(), v.toMinValue(1)), 1)
	}),
	async (filtros) => {
		const user = await requirePermission('cotizaciones', 'view');
		const veImportes = await puedeVerImportes(user, 'cotizaciones');
		const resultado = await listarCotizaciones({
			...filtros,
			sort: !veImportes && filtros.sort === 'total' ? undefined : filtros.sort
		});
		if (veImportes) return resultado;
		return {
			...resultado,
			totales: resultado.totales.map((fila) => ({ ...fila, importe: 0 })),
			data: resultado.data.map((cotizacion) => ocultar(cotizacion, ['precio_total']))
		};
	}
);

export const getCotizacionById = query(v.number(), async (id) => {
	const user = await requirePermission('cotizaciones', 'view');
	const veImportes = await puedeVerImportes(user, 'cotizaciones');
	const [cotizacion] = await db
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

	const [transiciones, lineasRaw, ordenes] = await Promise.all([
		transicionesDesde(cotizacion.estado.id),
		db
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
		cotizacion.pedido_id
			? db
					.select({ id: ordenes_fabricacion.id })
					.from(ordenes_fabricacion)
					.innerJoin(lineas_pedido, eq(ordenes_fabricacion.linea_pedido_id, lineas_pedido.id))
					.where(eq(lineas_pedido.pedido_id, cotizacion.pedido_id))
					.orderBy(ordenes_fabricacion.id)
			: Promise.resolve([])
	]);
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
});

export const getEstadosCotizacion = query(async () => {
	await requirePermission('cotizaciones', 'view');
	return listarEstados('cotizacion');
});

export const getHistorialCotizacion = query(v.number(), async (cotizacionId) => {
	await requirePermission('cotizaciones', 'view');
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
});

export const getNotasCotizacion = query(v.number(), async (cotizacionId) => {
	await requirePermission('cotizaciones', 'view');

	return db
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
});
