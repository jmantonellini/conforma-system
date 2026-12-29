import { error } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import {
	facturas,
	lineas_pedido,
	movimientos_stock,
	ordenes_fabricacion,
	pagos,
	pedidos,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { clavesAdjuntos } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { fechaDesdeInput, fechaInput } from '#lib/utils/fechas.ts';
import { fechaDeEntrega } from './pedidos.server';
import { MOTIVOS_RETENCION_ENVIO, type MotivoRetencionEnvio } from './tipos';

async function motivoParaNoEliminar(ejecutor: Ejecutor, pedidoId: number) {
	const lineas = sql`(select id from ${lineas_pedido} where ${lineas_pedido.pedido_id} = ${pedidoId})`;
	const [uso] = await ejecutor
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

export async function eliminarPedidoServicio(ejecutor: Ejecutor, pedidoId: number) {
	const motivo = await motivoParaNoEliminar(ejecutor, pedidoId);
	if (motivo) {
		error(400, `No se puede eliminar porque ${motivo}. Si el pedido no va más, cancelalo.`);
	}
	const claves = await clavesAdjuntos('pedido', pedidoId);
	const [eliminado] = await ejecutor
		.delete(pedidos)
		.where(eq(pedidos.id, pedidoId))
		.returning({ id: pedidos.id });
	if (!eliminado) error(404, 'Pedido no encontrado');
	return claves;
}

export async function editarDatosPedidoTx(
	tx: Tx,
	{
		id,
		factura,
		fecha_entrega_prometida,
		fecha_entrega_real,
		observaciones
	}: {
		id: number;
		factura: string | null;
		fecha_entrega_prometida: string | null;
		fecha_entrega_real?: string;
		observaciones: string | null;
	},
	usuarioId: number
) {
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
		usuarioId,
		accion: 'edicion',
		detalle: cambios.join('\n')
	});
}

export async function retenerEnvioTx(
	tx: Tx,
	{ id, motivo, nota }: { id: number; motivo: MotivoRetencionEnvio; nota?: string },
	usuarioId: number
) {
	if (motivo === 'otro' && !nota) error(400, 'Contá por qué se retiene el envío');
	const [actualizado] = await tx
		.update(pedidos)
		.set({
			envio_retenido_motivo: motivo,
			envio_retenido_nota: nota || null,
			envio_retenido_por: usuarioId,
			envio_retenido_at: new Date(),
			updated_at: new Date()
		})
		.where(eq(pedidos.id, id))
		.returning({ id: pedidos.id });
	if (!actualizado) error(404, 'Pedido no encontrado');
	await registrarAuditoria(tx, {
		entidad: 'pedido',
		entidadId: id,
		usuarioId,
		accion: 'envio',
		detalle: [`Envío retenido: ${MOTIVOS_RETENCION_ENVIO[motivo]}`, nota].filter(Boolean).join('\n')
	});
}

export async function liberarEnvioTx(tx: Tx, id: number, usuarioId: number) {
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
		usuarioId,
		accion: 'envio',
		detalle: 'Envío liberado: listo para enviar'
	});
}
