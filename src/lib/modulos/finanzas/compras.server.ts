import { and, eq, sql } from 'drizzle-orm';
import {
	comprobantes_compra,
	orden_pago_imputaciones,
	ordenes_pago
} from '#lib/server/db/schema/index.ts';
import { ref } from './sql.server';

export const imputadoComprobante = sql<number>`coalesce((
	select sum(${ref(orden_pago_imputaciones.importe)})
	from ${orden_pago_imputaciones}
	join ${ordenes_pago} on ${ref(ordenes_pago.id)} = ${ref(orden_pago_imputaciones.orden_pago_id)}
	where ${ref(orden_pago_imputaciones.comprobante_id)} = ${ref(comprobantes_compra.id)}
		and not ${ref(ordenes_pago.anulado)}
), 0)`.mapWith(Number);

export const saldoComprobante =
	sql<number>`(${ref(comprobantes_compra.total)} - ${ref(comprobantes_compra.pagado_previo)} - (${imputadoComprobante}))`.mapWith(
		Number
	);

export const esCredito = sql<boolean>`${comprobantes_compra.tipo} like 'NC%'`;

export const comprobanteVigente = eq(comprobantes_compra.anulado, false);

export const pendienteDeProveedor = (proveedorId: number) =>
	and(
		eq(comprobantes_compra.proveedor_id, proveedorId),
		comprobanteVigente,
		sql`${saldoComprobante} > 0.009`
	);
