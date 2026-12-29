import { eq } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import type { Tx } from '#lib/server/db/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { contactos, cotizaciones, pedidos } from '#lib/server/db/schema/index.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import {
	ENTREGA_VACIA,
	ETIQUETA_MODALIDAD,
	ETIQUETA_TIPO_TRABAJO,
	localidadCompleta,
	resolverEntrega,
	tieneDatosEntrega,
	type DatosEntrega,
	type TipoTrabajo
} from '#lib/modulos/ventas/trabajo.ts';

export const columnasEntrega = (tabla: typeof pedidos | typeof contactos) => ({
	consumidor_final: tabla.entrega_consumidor_final,
	transportista: tabla.entrega_transportista,
	direccion: tabla.entrega_direccion,
	localidad: tabla.entrega_localidad,
	modalidad: tabla.entrega_modalidad,
	provincia: tabla.entrega_provincia,
	codigo_postal: tabla.entrega_codigo_postal,
	recibe: tabla.entrega_recibe,
	telefono: tabla.entrega_telefono,
	indicaciones: tabla.entrega_indicaciones
});

export const valoresEntrega = (entrega: Partial<DatosEntrega>) => ({
	entrega_transportista: entrega.transportista?.trim() || null,
	entrega_direccion: entrega.direccion?.trim() || null,
	entrega_localidad: entrega.localidad?.trim() || null,
	entrega_modalidad: entrega.modalidad || null,
	entrega_provincia: entrega.provincia?.trim() || null,
	entrega_codigo_postal: entrega.codigo_postal?.trim() || null,
	entrega_recibe: entrega.recibe?.trim() || null,
	entrega_telefono: entrega.telefono?.trim() || null,
	entrega_indicaciones: entrega.indicaciones?.trim() || null,
	entrega_consumidor_final: entrega.consumidor_final ?? false
});

export async function entregaDelPedido(tx: Ejecutor, pedidoId: number) {
	const [fila] = await tx
		.select({
			contacto_id: pedidos.contacto_id,
			propia: columnasEntrega(pedidos),
			cliente: columnasEntrega(contactos)
		})
		.from(pedidos)
		.leftJoin(contactos, eq(contactos.id, pedidos.contacto_id))
		.where(eq(pedidos.id, pedidoId));
	if (!fila) error(404, 'Pedido no encontrado');
	return {
		contactoId: fila.contacto_id,
		...resolverEntrega(fila.propia ?? ENTREGA_VACIA, fila.cliente)
	};
}

export async function fijarEntregaDelCliente(tx: Tx, pedidoId: number) {
	const entrega = await entregaDelPedido(tx, pedidoId);
	if (entrega.origen !== 'cliente' || !tieneDatosEntrega(entrega.datos)) return;
	await tx.update(pedidos).set(valoresEntrega(entrega.datos)).where(eq(pedidos.id, pedidoId));
}

const describirEntrega = (entrega: DatosEntrega) =>
	tieneDatosEntrega(entrega)
		? [
				entrega.transportista,
				entrega.modalidad && ETIQUETA_MODALIDAD[entrega.modalidad],
				entrega.direccion,
				localidadCompleta(entrega),
				entrega.recibe && `Recibe ${entrega.recibe}`,
				entrega.telefono,
				entrega.consumidor_final && 'Declarar como consumidor final',
				entrega.indicaciones
			]
				.filter(Boolean)
				.join(' · ')
		: 'Datos de entrega quitados';

export async function guardarEntregaTx(
	tx: Tx,
	{ pedidoId, entrega }: { pedidoId: number; entrega: DatosEntrega },
	{
		guardarEnContacto,
		puedeEditarContacto
	}: { guardarEnContacto: boolean; puedeEditarContacto: () => Promise<boolean> },
	usuarioId: number
) {
	const valores = valoresEntrega(entrega);
	const [pedido] = await tx
		.select({ contacto_id: pedidos.contacto_id })
		.from(pedidos)
		.where(eq(pedidos.id, pedidoId))
		.for('update');
	if (!pedido) error(404, 'Pedido no encontrado');
	await tx.update(pedidos).set(valores).where(eq(pedidos.id, pedidoId));
	if (guardarEnContacto) {
		if (!(await puedeEditarContacto())) error(403, 'No tenés permiso para editar el contacto');
		await tx.update(contactos).set(valores).where(eq(contactos.id, pedido.contacto_id));
	}
	await registrarAuditoria(tx, {
		entidad: 'pedido',
		entidadId: pedidoId,
		usuarioId,
		accion: 'entrega',
		detalle: describirEntrega(entrega)
	});
}

export async function cambiarTipoTrabajoTx(
	tx: Tx,
	id: number,
	tipo: TipoTrabajo,
	usuarioId: number
) {
	const [actual] = await tx
		.select({ tipo: pedidos.tipo_trabajo })
		.from(pedidos)
		.where(eq(pedidos.id, id))
		.for('update');
	if (!actual) error(404, 'Pedido no encontrado');
	if (actual.tipo === tipo) return;
	await tx.update(pedidos).set({ tipo_trabajo: tipo }).where(eq(pedidos.id, id));
	await tx.update(cotizaciones).set({ tipo_trabajo: tipo }).where(eq(cotizaciones.pedido_id, id));
	await registrarAuditoria(tx, {
		entidad: 'pedido',
		entidadId: id,
		usuarioId,
		accion: 'tipo_trabajo',
		detalle: `${ETIQUETA_TIPO_TRABAJO[actual.tipo]} → ${ETIQUETA_TIPO_TRABAJO[tipo]}`
	});
}
