import { and, desc, eq, inArray } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import { empleados, logs_sistema, usuarios } from '#lib/server/db/schema/index.ts';

export type EntidadAuditada =
	| 'cotizacion'
	| 'pedido'
	| 'orden_fabricacion'
	| 'comprobante_compra'
	| 'orden_pago'
	| 'orden_entrega'
	| 'empleado';
export type AccionAuditada =
	| 'edicion'
	| 'moneda'
	| 'ajuste'
	| 'pago'
	| 'pago_eliminado'
	| 'entrega'
	| 'tipo_trabajo'
	| 'recepcion'
	| 'producto'
	| 'numeracion'
	| 'factura'
	| 'factura_vinculada'
	| 'factura_desvinculada'
	| 'cheque'
	| 'envio'
	| 'creacion'
	| 'preparacion'
	| 'carga'
	| 'entrega_hecha'
	| 'reapertura'
	| 'anulacion'
	| 'alta'
	| 'baja'
	| 'reingreso';

export const TITULO_ACCION: Record<AccionAuditada, string> = {
	edicion: 'Datos editados',
	moneda: 'Moneda cambiada',
	ajuste: 'Precio ajustado',
	pago: 'Pago modificado',
	pago_eliminado: 'Pago eliminado',
	entrega: 'Datos de entrega',
	tipo_trabajo: 'Tipo de trabajo cambiado',
	recepcion: 'Pieza del cliente recibida',
	producto: 'Producto cambiado',
	numeracion: 'Unidades numeradas',
	factura: 'Factura emitida',
	factura_vinculada: 'Factura vinculada',
	factura_desvinculada: 'Factura desvinculada',
	cheque: 'Cheque modificado',
	envio: 'Envío',
	creacion: 'Orden creada',
	preparacion: 'Preparada',
	carga: 'Cargada en el vehículo',
	entrega_hecha: 'Entregada',
	reapertura: 'Vuelve a preparación',
	anulacion: 'Anulada',
	alta: 'Alta',
	baja: 'Baja',
	reingreso: 'Reingreso'
};

export async function registrarAuditoria(
	tx: Tx,
	registro: {
		entidad: EntidadAuditada;
		entidadId: number;
		usuarioId: number;
		accion: AccionAuditada;
		detalle: string;
	}
) {
	await tx.insert(logs_sistema).values({
		entidad: registro.entidad,
		entidad_id: registro.entidadId,
		usuario_id: registro.usuarioId,
		accion: registro.accion,
		detalles: registro.detalle
	});
}

export async function historialAuditoria(entidad: EntidadAuditada, entidadIds: number[]) {
	if (!entidadIds.length) return [];
	const filas = await db
		.select({
			id: logs_sistema.id,
			entidad_id: logs_sistema.entidad_id,
			accion: logs_sistema.accion,
			detalle: logs_sistema.detalles,
			fecha: logs_sistema.created_at,
			empleado: empleados.nombre,
			usuario: usuarios.username
		})
		.from(logs_sistema)
		.leftJoin(usuarios, eq(logs_sistema.usuario_id, usuarios.id))
		.leftJoin(empleados, eq(usuarios.empleado_id, empleados.id))
		.where(and(eq(logs_sistema.entidad, entidad), inArray(logs_sistema.entidad_id, entidadIds)))
		.orderBy(desc(logs_sistema.created_at));
	return filas.map((fila) => ({
		...fila,
		titulo: TITULO_ACCION[fila.accion as AccionAuditada] ?? 'Cambio registrado',
		empleado: fila.empleado ?? fila.usuario
	}));
}
