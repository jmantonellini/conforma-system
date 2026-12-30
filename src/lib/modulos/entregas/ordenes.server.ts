import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import type { Tx } from '#lib/server/db/index.ts';
import { siguienteCorrelativo } from '#lib/server/db/numeracion.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import {
	contactos,
	depositos,
	insumo_presentaciones,
	insumos,
	lugares,
	orden_entrega_lineas,
	ordenes_entrega,
	unidadInsumo,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { notificar } from '#lib/modulos/notificaciones/notificaciones.server.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { lugarAccesible, type AccesoEntregas } from './acceso.server';
import type { DatosOrdenEntrega } from './ordenes.schema';
import { nivelTope, porcentajeTope, usoTope } from './tope';
import { topeConPedido } from './tope.server';
import { ESTADO_ENTREGA, admiteAccion, formatearOrdenEntrega, type AccionEntrega } from './tipos';

export async function bloquearOrdenTx(
	tx: Tx,
	id: number,
	accion: AccionEntrega,
	acceso: AccesoEntregas
) {
	const [orden] = await tx
		.select()
		.from(ordenes_entrega)
		.where(and(eq(ordenes_entrega.id, id), lugarAccesible(ordenes_entrega.lugar_id, acceso)))
		.for('update');
	if (!orden) error(404, 'Orden de entrega no encontrada');
	if (!admiteAccion(orden.estado, accion)) {
		error(
			409,
			`${formatearOrdenEntrega(orden.numero)} está ${ESTADO_ENTREGA[orden.estado].nombre.toLowerCase()}: actualizá la pantalla`
		);
	}
	return orden;
}

async function armarLineasTx(tx: Tx, datos: DatosOrdenEntrega) {
	const previas = datos.id
		? await tx
				.select({
					insumo_id: orden_entrega_lineas.insumo_id,
					presentacion_id: orden_entrega_lineas.presentacion_id
				})
				.from(orden_entrega_lineas)
				.where(eq(orden_entrega_lineas.orden_entrega_id, datos.id))
		: [];
	const encontrados = await tx
		.select({ id: insumos.id, activo: insumos.activo, unidad: unidadInsumo })
		.from(insumos)
		.where(
			inArray(
				insumos.id,
				datos.lineas.map((linea) => linea.insumo_id)
			)
		);
	const presentacionIds = datos.lineas.flatMap((linea) => linea.presentacion_id ?? []);
	const presentaciones = presentacionIds.length
		? await tx
				.select()
				.from(insumo_presentaciones)
				.where(inArray(insumo_presentaciones.id, presentacionIds))
		: [];
	return datos.lineas.map((linea, posicion) => {
		const insumo = encontrados.find((i) => i.id === linea.insumo_id);
		if (!insumo || !(insumo.activo || previas.some((p) => p.insumo_id === insumo.id))) {
			error(400, 'Hay un insumo que ya no está disponible');
		}
		const presentacion = presentaciones.find((p) => p.id === linea.presentacion_id);
		if (linea.presentacion_id) {
			const yaEstaba = previas.some((p) => p.presentacion_id === linea.presentacion_id);
			if (presentacion?.insumo_id !== insumo.id || !(presentacion.activo || yaEstaba)) {
				error(400, 'Hay una presentación que ya no está disponible');
			}
		}
		return {
			posicion,
			insumo_id: insumo.id,
			presentacion_id: presentacion?.id ?? null,
			factor: presentacion?.factor ?? 1,
			unidad: presentacion?.nombre ?? insumo.unidad,
			cantidad: linea.cantidad
		};
	});
}

export async function guardarOrdenEntregaTx(
	tx: Tx,
	datos: DatosOrdenEntrega,
	acceso: AccesoEntregas
) {
	const actual = datos.id ? await bloquearOrdenTx(tx, datos.id, 'editar', acceso) : null;
	const [lugar] = await tx
		.select({
			nombre: lugares.nombre,
			activo: lugares.activo,
			deposito_id: lugares.deposito_id,
			sede_id: depositos.sede_id,
			cliente: contactos.razon_social
		})
		.from(lugares)
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.innerJoin(depositos, eq(depositos.id, lugares.deposito_id))
		.where(and(eq(lugares.id, datos.lugar_id), lugarAccesible(lugares.id, acceso)));
	const mismoLugar = actual?.lugar_id === datos.lugar_id;
	if (!lugar || !(lugar.activo || mismoLugar)) error(400, 'Elegí un lugar activo');

	const deposito_id =
		(acceso.todos ? datos.deposito_id : undefined) ??
		(actual && mismoLugar ? actual.deposito_id : lugar.deposito_id);
	const [deposito] = await tx
		.select({ activo: depositos.activo, sede_id: depositos.sede_id })
		.from(depositos)
		.where(eq(depositos.id, deposito_id))
		.for('share');
	if (!deposito?.activo) error(400, 'Elegí un depósito activo');
	if (deposito.sede_id !== lugar.sede_id) {
		error(
			400,
			'Ese depósito es de otra sede. Transferí los insumos a un depósito de la sede del lugar'
		);
	}
	const supervisor_id = acceso.todos
		? (datos.supervisor_id ?? null)
		: actual
			? actual.supervisor_id
			: acceso.usuarioId;
	await exigirExistentes(tx, usuarios, supervisor_id, 'Supervisor no encontrado');

	const lineas = await armarLineasTx(tx, datos);
	const valores = {
		lugar_id: datos.lugar_id,
		deposito_id,
		supervisor_id,
		fecha_entrega: datos.fecha_entrega ? fechaDesdeInput(datos.fecha_entrega) : null,
		orden_compra_cliente: datos.orden_compra_cliente || null,
		notas: datos.notas || null
	};
	let id = datos.id;
	if (id) {
		await tx
			.update(ordenes_entrega)
			.set({ ...valores, updated_at: new Date() })
			.where(eq(ordenes_entrega.id, id));
		await tx.delete(orden_entrega_lineas).where(eq(orden_entrega_lineas.orden_entrega_id, id));
	} else {
		const numero = await siguienteCorrelativo(tx, 'ordenes_entrega');
		[{ id }] = await tx
			.insert(ordenes_entrega)
			.values({ ...valores, numero, creada_por: acceso.usuarioId })
			.returning({ id: ordenes_entrega.id });
		const tope = await topeConPedido(
			{ lugar_id: datos.lugar_id, lineas: datos.lineas },
			acceso,
			tx
		);
		const uso = tope ? usoTope(tope) : 0;
		await notificar(
			{ permisos: [{ modulo: 'entregas', accion: 'preparar' }], administradores: true },
			{
				modulo: 'entrega',
				titulo: `${formatearOrdenEntrega(numero)} para preparar`,
				mensaje: [
					`${lugar.nombre} · ${lugar.cliente}`,
					valores.notas && 'Tiene notas',
					nivelTope(uso) === 'excedido' && `Llega al ${porcentajeTope(uso)} del tope mensual`
				]
					.filter(Boolean)
					.join('. '),
				link: `/entregas/${id}`
			},
			{ actor: acceso.usuarioId, ejecutor: tx, sedeId: deposito.sede_id }
		);
	}
	const ordenId = id;
	await tx
		.insert(orden_entrega_lineas)
		.values(lineas.map((linea) => ({ ...linea, orden_entrega_id: ordenId })));
	await registrarAuditoria(tx, {
		entidad: 'orden_entrega',
		entidadId: ordenId,
		usuarioId: acceso.usuarioId,
		accion: datos.id ? 'edicion' : 'creacion',
		detalle: `${lineas.length} ${lineas.length === 1 ? 'renglón' : 'renglones'} para ${lugar.nombre}`
	});
	return ordenId;
}

export async function eliminarOrdenEntregaTx(tx: Tx, id: number, acceso: AccesoEntregas) {
	await bloquearOrdenTx(tx, id, 'eliminar', acceso);
	await tx.delete(ordenes_entrega).where(eq(ordenes_entrega.id, id));
}

export const lineasDeOrdenTx = (tx: Tx, ordenId: number) =>
	tx
		.select()
		.from(orden_entrega_lineas)
		.where(eq(orden_entrega_lineas.orden_entrega_id, ordenId))
		.orderBy(asc(orden_entrega_lineas.posicion));
