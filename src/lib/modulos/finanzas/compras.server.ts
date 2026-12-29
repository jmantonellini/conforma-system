import { error } from '@sveltejs/kit';
import { and, eq, sql } from 'drizzle-orm';
import type { db, Tx } from '#lib/server/db/index.ts';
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

export async function anularComprobanteTx(tx: Tx, id: number) {
	const [bloqueado] = await tx
		.select({ id: comprobantes_compra.id })
		.from(comprobantes_compra)
		.where(eq(comprobantes_compra.id, id))
		.for('update');
	if (!bloqueado) error(404, 'Comprobante no encontrado');
	const [comprobante] = await tx
		.select({ proveedor_id: comprobantes_compra.proveedor_id, imputado: imputadoComprobante })
		.from(comprobantes_compra)
		.where(eq(comprobantes_compra.id, id));
	if (comprobante.imputado > 0) {
		error(400, 'El comprobante tiene pagos: anulá primero las órdenes de pago');
	}
	await tx.update(comprobantes_compra).set({ anulado: true }).where(eq(comprobantes_compra.id, id));
	return comprobante.proveedor_id;
}

export const esCredito = sql<boolean>`${comprobantes_compra.tipo} like 'NC%'`;

export const comprobanteVigente = eq(comprobantes_compra.anulado, false);

export const pendienteDeProveedor = (proveedorId: number) =>
	and(
		eq(comprobantes_compra.proveedor_id, proveedorId),
		comprobanteVigente,
		sql`${saldoComprobante} > 0.009`
	);

export function saldosDeComprobantes(ejecutor: Tx | typeof db) {
	const pagos = ejecutor.$with('pagos_comprobante').as(
		ejecutor
			.select({
				comprobante_id: orden_pago_imputaciones.comprobante_id,
				imputado: sql<number>`sum(${orden_pago_imputaciones.importe})`.as('imputado')
			})
			.from(orden_pago_imputaciones)
			.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_imputaciones.orden_pago_id))
			.where(eq(ordenes_pago.anulado, false))
			.groupBy(orden_pago_imputaciones.comprobante_id)
	);
	const saldo =
		sql<number>`(${comprobantes_compra.total} - ${comprobantes_compra.pagado_previo} - coalesce(${pagos.imputado}, 0))`.mapWith(
			Number
		);
	return { pagos, saldo, conSaldo: and(comprobanteVigente, sql`${saldo} > 0.009`) };
}

export function deudasPorProveedor(ejecutor: Tx | typeof db) {
	const { pagos, saldo, conSaldo } = saldosDeComprobantes(ejecutor);
	return ejecutor
		.with(pagos)
		.select({
			proveedor_id: comprobantes_compra.proveedor_id,
			moneda: comprobantes_compra.moneda,
			comprobantes: sql<number>`count(*)`.mapWith(Number),
			saldo: sql<number>`sum(case when ${esCredito} then -${saldo} else ${saldo} end)`.mapWith(
				Number
			),
			vencido:
				sql<number>`coalesce(sum(${saldo}) filter (where not (${esCredito}) and ${comprobantes_compra.fecha_vencimiento} < now()), 0)`.mapWith(
					Number
				),
			proximo_vencimiento: sql<Date | null>`min(${comprobantes_compra.fecha_vencimiento}) filter (where not (${esCredito}))`
		})
		.from(comprobantes_compra)
		.leftJoin(pagos, eq(pagos.comprobante_id, comprobantes_compra.id))
		.where(conSaldo)
		.groupBy(comprobantes_compra.proveedor_id, comprobantes_compra.moneda);
}

export function anticiposPorProveedor(ejecutor: Tx | typeof db, proveedorId?: number) {
	const delProveedor = proveedorId ? eq(ordenes_pago.proveedor_id, proveedorId) : undefined;
	const aplicado = ejecutor.$with('aplicado_orden').as(
		ejecutor
			.select({
				orden_pago_id: orden_pago_imputaciones.orden_pago_id,
				imputado:
					sql<number>`sum(case when ${esCredito} then -${orden_pago_imputaciones.importe} else ${orden_pago_imputaciones.importe} end)`.as(
						'imputado'
					)
			})
			.from(orden_pago_imputaciones)
			.innerJoin(
				comprobantes_compra,
				eq(comprobantes_compra.id, orden_pago_imputaciones.comprobante_id)
			)
			.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_imputaciones.orden_pago_id))
			.where(delProveedor)
			.groupBy(orden_pago_imputaciones.orden_pago_id)
	);
	const saldo = sql<number>`${ordenes_pago.total} - coalesce(${aplicado.imputado}, 0)`;
	return ejecutor
		.with(aplicado)
		.select({
			proveedor_id: ordenes_pago.proveedor_id,
			moneda: ordenes_pago.moneda,
			saldo: sql<number>`sum(${saldo})`.mapWith(Number)
		})
		.from(ordenes_pago)
		.leftJoin(aplicado, eq(aplicado.orden_pago_id, ordenes_pago.id))
		.where(and(eq(ordenes_pago.anulado, false), delProveedor, sql`${saldo} > 0.009`))
		.groupBy(ordenes_pago.proveedor_id, ordenes_pago.moneda);
}
