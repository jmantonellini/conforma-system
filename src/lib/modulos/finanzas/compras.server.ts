import { error } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import {
	comprobante_compra_cuentas,
	comprobantes_compra,
	orden_pago_imputaciones,
	ordenes_pago
} from '#lib/server/db/schema/index.ts';
import { cuentasImputables } from './contabilidad.server';
import { ref } from './sql.server';
import type { CategoriaCompra } from './tipos';

export type ImputacionCompra = { cuenta_id: number; importe: number };

export async function guardarImputacionesTx(
	tx: Tx,
	comprobanteId: number,
	neto: number,
	imputaciones: ImputacionCompra[]
) {
	const suma = redondearPrecio(imputaciones.reduce((s, i) => s + i.importe, 0));
	if (imputaciones.length && Math.abs(suma - neto) > 0.009) {
		error(400, 'Las cuentas contables tienen que sumar el neto del comprobante');
	}
	if (new Set(imputaciones.map((i) => i.cuenta_id)).size !== imputaciones.length) {
		error(400, 'Hay una cuenta contable repetida');
	}
	await cuentasImputables(
		tx,
		imputaciones.map((i) => i.cuenta_id)
	);
	await tx
		.delete(comprobante_compra_cuentas)
		.where(eq(comprobante_compra_cuentas.comprobante_id, comprobanteId));
	if (!imputaciones.length) return;
	await tx.insert(comprobante_compra_cuentas).values(
		imputaciones.map((i) => ({
			comprobante_id: comprobanteId,
			cuenta_contable_id: i.cuenta_id,
			importe: i.importe
		}))
	);
}

export async function categoriaDeCuentasTx(
	tx: Tx,
	imputaciones: ImputacionCompra[],
	porDefecto: CategoriaCompra
) {
	if (!imputaciones.length) return porDefecto;
	const principal = imputaciones.reduce((a, b) => (b.importe > a.importe ? b : a));
	const [cuenta] = await cuentasImputables(tx, [principal.cuenta_id]);
	return cuenta.categoria ?? porDefecto;
}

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
