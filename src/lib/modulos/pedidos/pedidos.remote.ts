import { avisarPedidoNuevo } from './avisos.server';
import { cambiarClientePedido } from './cliente.server';
import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, form, query, requested } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import {
	facturas,
	lineas_pedido,
	movimientos_stock,
	ordenes_fabricacion,
	pagos,
	pedidos,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { eq, sql } from 'drizzle-orm';
import {
	ocultar,
	puedeVerImportes,
	requireImportes,
	requirePermission
} from '#lib/server/auth/permissions.ts';
import { listarEstados } from '#lib/server/estados.ts';
import { clavesAdjuntos, eliminarArchivos } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { getInsumosVenta } from '#lib/modulos/ventas/catalogo.remote.ts';
import {
	PedidoSchema,
	crearPedidoServicio,
	cambiarEstadoPedidoServicio,
	fechaDeEntrega,
	getHistorialPedidoServicio,
	getLineasPedidoSinOrdenServicio,
	getPedidosActivosServicio,
	getPedidosListado,
	obtenerPedidoDetalle
} from '#lib/modulos/pedidos/pedidos.server.ts';
import {
	EdicionPedidoSchema,
	bloqueosLineasPedido,
	editarPedidoServicio
} from '#lib/modulos/pedidos/edicion.server.ts';
import { cambiarMonedaTx } from '#lib/modulos/ventas/moneda.server.ts';
import { CambioMonedaSchema } from '#lib/modulos/ventas/moneda.schema.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { fechaDesdeInput, fechaInput } from '#lib/utils/fechas.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { TIPOS_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';
import { direction } from '#lib/server/listados.ts';
import {
	FILTRO_COBRO_PEDIDOS,
	FILTRO_ENTREGA_PEDIDOS,
	MOTIVOS_RETENCION_ENVIO,
	ORDEN_PEDIDOS,
	type MotivoRetencionEnvio
} from '#lib/modulos/pedidos/tipos.ts';

const idDesdeTexto = v.pipe(v.union([v.string(), v.number()]), v.transform(Number), v.integer());

function refrescarPedidos(id?: number) {
	requested(getPedidos, 1).refreshAll();
	getPedidosActivos({}).refresh();
	if (id) {
		getPedidoById(id).refresh();
		getHistorialPedido(id).refresh();
	}
}

const FiltrosPedidosSchema = v.object({
	search: v.optional(v.string()),
	estados: v.optional(v.array(v.pipe(v.number(), v.integer()))),
	tipos: v.optional(v.array(v.picklist(TIPOS_TRABAJO))),
	monedas: v.optional(v.array(v.picklist(MONEDAS))),
	fecha: v.optional(v.string()),
	entrega: v.optional(v.picklist(FILTRO_ENTREGA_PEDIDOS.map((filtro) => filtro.valor))),
	cobro: v.optional(v.picklist(FILTRO_COBRO_PEDIDOS.map((filtro) => filtro.valor))),
	sort: v.optional(v.picklist(ORDEN_PEDIDOS)),
	direction,
	page: v.optional(v.pipe(v.number(), v.toMinValue(1)), 1),
	limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
});

export const getPedidos = query(FiltrosPedidosSchema, async (filtros) => {
	const user = await requirePermission('pedidos', 'view');
	const veImportes = await puedeVerImportes(user, 'pedidos');
	const resultado = await getPedidosListado({
		...filtros,
		cobro: veImportes ? filtros.cobro : undefined,
		sort: !veImportes && filtros.sort === 'total' ? undefined : filtros.sort
	});
	if (veImportes) return resultado;
	return {
		...resultado,
		totales: resultado.totales.map((fila) => ({ ...fila, importe: 0, saldo: 0 })),
		data: resultado.data.map((pedido) => ocultar(pedido, ['total', 'pagado']))
	};
});

export const getPedidoById = query(v.number(), async (id) => {
	const user = await requirePermission('pedidos', 'view');
	const detalle = await obtenerPedidoDetalle(id);
	if (await puedeVerImportes(user, 'pedidos')) return detalle;

	return {
		...detalle,
		pedido: ocultar(detalle.pedido, [
			'anticipo',
			'total',
			'monto_credito_distribuidor',
			'porcentaje_comision_distribuidor',
			'monto_comision_distribuidor'
		]),
		lineas: detalle.lineas.map((linea) =>
			ocultar(linea, [
				'precio_unitario',
				'precio_lista_unitario',
				'margen_porcentaje',
				'costo_materiales',
				'subtotal',
				'insumos_snapshot'
			])
		),
		insumosAdicionales: detalle.insumosAdicionales.map((insumo) =>
			ocultar(insumo, ['costo_unitario', 'precio_lista_unitario', 'precio_unitario'])
		)
	};
});

export const getEstadosPedido = query(async () => {
	await requirePermission('pedidos', 'view');
	return listarEstados('pedido');
});

export const getLineasPedidoSinOrden = query(
	v.object({
		pedido_id: v.optional(idDesdeTexto),
		limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
	}),
	async (filtros) => {
		await requirePermission('fabricacion', 'view');
		return getLineasPedidoSinOrdenServicio(filtros);
	}
);

export const getHistorialPedido = query(v.number(), async (pedidoId) => {
	const user = await requirePermission('pedidos', 'view');
	const historial = await getHistorialPedidoServicio(pedidoId);
	if (await puedeVerImportes(user, 'pedidos')) return historial;
	return historial.map((evento) =>
		evento.tipo === 'pago' ? { ...evento, detalle: null } : evento
	);
});

export const getPedidosActivos = query(
	v.object({ semana: v.optional(v.boolean()) }),
	async ({ semana }) => {
		const user = await requirePermission('pedidos', 'view');
		const activos = await getPedidosActivosServicio({ semana });
		if (await puedeVerImportes(user, 'pedidos')) return activos;
		return activos.map((pedido) => ocultar(pedido, ['total', 'saldo_pendiente']));
	}
);

export const cambiarEstadoPedido = command(
	v.object({
		pedido_id: idDesdeTexto,
		estado_destino_id: idDesdeTexto,
		comentario: v.optional(v.string()),
		fecha_entrega: v.optional(v.pipe(v.string(), v.isoDate('Fecha inválida')))
	}),
	async (cambio) => {
		const user = await requirePermission('pedidos', 'edit');
		const resultado = await cambiarEstadoPedidoServicio(cambio, user.id);
		refrescarPedidos(cambio.pedido_id);
		return resultado;
	}
);

async function motivoParaNoEliminar(pedidoId: number) {
	const lineas = sql`(select id from ${lineas_pedido} where ${lineas_pedido.pedido_id} = ${pedidoId})`;
	const [uso] = await db
		.select({
			ordenes:
				sql<number>`(select count(*) from ${ordenes_fabricacion} where ${ordenes_fabricacion.linea_pedido_id} in ${lineas})`.mapWith(
					Number
				),
			unidades:
				sql<number>`(select count(*) from ${unidades_fabricacion} where ${unidades_fabricacion.linea_pedido_id} in ${lineas})`.mapWith(
					Number
				),
			stock:
				sql<number>`(select count(*) from ${movimientos_stock} where ${movimientos_stock.linea_pedido_id} in ${lineas})`.mapWith(
					Number
				),
			pagos:
				sql<number>`(select count(*) from ${pagos} where ${pagos.pedido_id} = ${pedidoId})`.mapWith(
					Number
				),
			facturas:
				sql<number>`(select count(*) from ${facturas} where ${facturas.pedido_id} = ${pedidoId} and ${facturas.estado} <> 'rechazada')`.mapWith(
					Number
				)
		})
		.from(sql`(select 1) as x`);
	if (uso.ordenes || uso.unidades) return 'tiene órdenes de fabricación';
	if (uso.stock) return 'tiene movimientos de stock';
	if (uso.pagos) return 'tiene cobros registrados';
	if (uso.facturas) return 'tiene facturas';
	return null;
}

export const eliminarPedido = command(v.number(), async (pedidoId) => {
	await requirePermission('pedidos', 'delete');
	const motivo = await motivoParaNoEliminar(pedidoId);
	if (motivo) {
		error(400, `No se puede eliminar porque ${motivo}. Si el pedido no va más, cancelalo.`);
	}
	const claves = await clavesAdjuntos('pedido', pedidoId);
	const [eliminado] = await db
		.delete(pedidos)
		.where(eq(pedidos.id, pedidoId))
		.returning({ id: pedidos.id });
	if (!eliminado) error(404, 'Pedido no encontrado');
	await eliminarArchivos(claves);
	refrescarPedidos();
	return { success: true };
});

export const crearPedido = form(PedidoSchema, async (data) => {
	const user = await requirePermission('pedidos', 'create');
	await requireImportes('pedidos');
	if (data.lineas.some((linea) => linea.stock_ubicacion_id)) {
		await requirePermission('stock', 'edit');
	}
	const creaInsumos = data.lineas.some((linea) => linea.nuevo_insumo);
	if (creaInsumos) await requirePermission('insumos', 'create');

	const pedido = await crearPedidoServicio(data, user.id);
	await avisarPedidoNuevo(pedido.id, user.id);
	refrescarPedidos();
	if (creaInsumos) getInsumosVenta({ documento: 'pedidos' }).refresh();
	return { pedidoId: pedido.id };
});

export const getPedidoParaEditar = query(v.number(), async (id) => {
	await requirePermission('pedidos', 'edit');
	await requireImportes('pedidos');
	const [detalle, bloqueos] = await Promise.all([
		obtenerPedidoDetalle(id),
		bloqueosLineasPedido(id)
	]);
	return {
		pedido: detalle.pedido,
		lineas: detalle.lineas.map((linea) => ({ ...linea, bloqueo: bloqueos.get(linea.id) ?? null })),
		insumosAdicionales: detalle.insumosAdicionales
	};
});

export const editarPedido = command(EdicionPedidoSchema, async (data) => {
	const user = await requirePermission('pedidos', 'edit');
	await requireImportes('pedidos');
	if (data.lineas.some((linea) => linea.nuevo_insumo)) await requirePermission('insumos', 'create');
	await editarPedidoServicio(data, user.id);
	refrescarPedidos(data.pedido_id);
	getPedidoParaEditar(data.pedido_id).refresh();
	return { success: true };
});

export const cambiarMonedaPedido = command(CambioMonedaSchema, async (cambio) => {
	const user = await requirePermission('pedidos', 'edit');
	await requireImportes('pedidos');
	await db.transaction((tx) => cambiarMonedaTx(tx, { ...cambio, documento: 'pedido' }, user.id));
	refrescarPedidos(cambio.id);
	return { success: true };
});

export const cambiarCliente = command(
	v.object({
		pedido_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		contacto_id: v.pipe(v.number(), v.integer(), v.minValue(1))
	}),
	async ({ pedido_id, contacto_id }) => {
		const user = await requirePermission('pedidos', 'edit');
		await cambiarClientePedido(pedido_id, contacto_id, user.id);
		refrescarPedidos(pedido_id);
		return { success: true };
	}
);

export const editarDatosPedido = command(
	v.object({
		id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		factura: v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(100))),
		fecha_entrega_prometida: v.nullable(v.pipe(v.string(), v.isoDate('Fecha inválida'))),
		fecha_entrega_real: v.optional(v.pipe(v.string(), v.isoDate('Fecha inválida'))),
		observaciones: v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000)))
	}),
	async ({ id, factura, fecha_entrega_prometida, fecha_entrega_real, observaciones }) => {
		const user = await requirePermission('pedidos', 'edit');
		await db.transaction(async (tx) => {
			const [actual] = await tx
				.select({
					factura: pedidos.factura,
					fecha: pedidos.fecha_entrega_prometida,
					entregado: pedidos.fecha_entrega_real,
					fecha_pedido: pedidos.fecha_pedido,
					observaciones: pedidos.observaciones
				})
				.from(pedidos)
				.where(eq(pedidos.id, id))
				.for('update');
			if (!actual) error(404, 'Pedido no encontrado');
			const nuevaFactura = factura || null;
			const nuevasObservaciones = observaciones || null;
			const fechaAnterior = actual.fecha ? fechaInput(actual.fecha) : null;
			const entregaAnterior = actual.entregado ? fechaInput(actual.entregado) : null;
			const cambiaEntrega =
				Boolean(entregaAnterior && fecha_entrega_real) && entregaAnterior !== fecha_entrega_real;
			const textoFecha = (valor: string | null) =>
				valor ? valor.split('-').reverse().join('/') : 'sin fecha';
			const cambios = [
				(actual.factura || null) !== nuevaFactura &&
					(nuevaFactura ? `Factura: ${nuevaFactura}` : 'Factura quitada'),
				fechaAnterior !== fecha_entrega_prometida &&
					`Entrega prometida: ${textoFecha(fechaAnterior)} → ${textoFecha(fecha_entrega_prometida)}`,
				cambiaEntrega &&
					`Fecha de entrega: ${textoFecha(entregaAnterior)} → ${textoFecha(fecha_entrega_real!)}`,
				(actual.observaciones || null) !== nuevasObservaciones &&
					(nuevasObservaciones ? 'Observaciones actualizadas' : 'Observaciones quitadas')
			].filter((cambio): cambio is string => Boolean(cambio));
			if (!cambios.length) return;
			await tx
				.update(pedidos)
				.set({
					factura: nuevaFactura,
					fecha_entrega_prometida: fecha_entrega_prometida
						? fechaDesdeInput(fecha_entrega_prometida)
						: null,
					observaciones: nuevasObservaciones,
					...(cambiaEntrega && {
						fecha_entrega_real: fechaDeEntrega(fecha_entrega_real, actual.fecha_pedido)
					}),
					updated_at: new Date()
				})
				.where(eq(pedidos.id, id));
			await registrarAuditoria(tx, {
				entidad: 'pedido',
				entidadId: id,
				usuarioId: user.id,
				accion: 'edicion',
				detalle: cambios.join('\n')
			});
		});
		refrescarPedidos(id);
		return { success: true };
	}
);

const pedidoId = v.pipe(v.number(), v.integer(), v.minValue(1));

export const retenerEnvio = command(
	v.object({
		id: pedidoId,
		motivo: v.picklist(
			Object.keys(MOTIVOS_RETENCION_ENVIO) as MotivoRetencionEnvio[],
			'Elegí el motivo'
		),
		nota: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500, 'Máximo 500 caracteres')))
	}),
	async ({ id, motivo, nota }) => {
		const user = await requirePermission('pedidos', 'edit');
		if (motivo === 'otro' && !nota) error(400, 'Contá por qué se retiene el envío');
		await db.transaction(async (tx) => {
			const [actualizado] = await tx
				.update(pedidos)
				.set({
					envio_retenido_motivo: motivo,
					envio_retenido_nota: nota || null,
					envio_retenido_por: user.id,
					envio_retenido_at: new Date(),
					updated_at: new Date()
				})
				.where(eq(pedidos.id, id))
				.returning({ id: pedidos.id });
			if (!actualizado) error(404, 'Pedido no encontrado');
			await registrarAuditoria(tx, {
				entidad: 'pedido',
				entidadId: id,
				usuarioId: user.id,
				accion: 'envio',
				detalle: [`Envío retenido: ${MOTIVOS_RETENCION_ENVIO[motivo]}`, nota]
					.filter(Boolean)
					.join('\n')
			});
		});
		refrescarPedidos(id);
		return { success: true };
	}
);

export const liberarEnvio = command(pedidoId, async (id) => {
	const user = await requirePermission('pedidos', 'edit');
	await db.transaction(async (tx) => {
		const [actualizado] = await tx
			.update(pedidos)
			.set({
				envio_retenido_motivo: null,
				envio_retenido_nota: null,
				envio_retenido_por: null,
				envio_retenido_at: null,
				updated_at: new Date()
			})
			.where(sql`${pedidos.id} = ${id} and ${pedidos.envio_retenido_motivo} is not null`)
			.returning({ id: pedidos.id });
		if (!actualizado) return;
		await registrarAuditoria(tx, {
			entidad: 'pedido',
			entidadId: id,
			usuarioId: user.id,
			accion: 'envio',
			detalle: 'Envío liberado: listo para enviar'
		});
	});
	refrescarPedidos(id);
	return { success: true };
});
