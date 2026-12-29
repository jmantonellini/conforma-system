import type { Moneda } from '#lib/utils/moneda.ts';
import {
	formatearDosDecimales,
	parsearNumeroDecimal,
	redondearPrecio
} from '#lib/utils/precios.ts';

type Factura = { id: number; codigo: string; fecha: Date; saldo: number; total?: number };
type Pedido<E> = {
	id: number;
	numero: string;
	fecha: Date;
	moneda: Moneda;
	saldo: number;
	total?: number | null;
	estado?: E;
};

export const cobrables = <E = null>(facturas: Factura[], pedidos: Pedido<E>[]) =>
	[
		...facturas.map(({ id, codigo, fecha, saldo, total = 0 }) => ({
			clave: `f${id}`,
			id,
			factura: true,
			numero: codigo,
			fecha,
			saldo,
			total,
			moneda: 'ARS' as Moneda,
			estado: null
		})),
		...pedidos.map(({ id, numero, fecha, saldo, total, moneda, estado = null as E }) => ({
			clave: `p${id}`,
			id,
			factura: false,
			numero,
			fecha,
			saldo,
			total: total ?? 0,
			moneda,
			estado
		}))
	].sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());

export function repartir<T extends { clave: string }>(
	items: T[],
	monto: number,
	saldoDe: (item: T) => number | null
) {
	let resto = redondearPrecio(monto);
	const importes: Record<string, string> = {};
	for (const item of items) {
		const saldo = saldoDe(item);
		if (saldo === null || resto <= 0) continue;
		const parte = Math.min(saldo, resto);
		importes[item.clave] = formatearDosDecimales(parte);
		resto = redondearPrecio(resto - parte);
	}
	return importes;
}

export function imputacionesDe(importes: Record<string, string>) {
	const de = (tipo: 'p' | 'f') =>
		Object.entries(importes)
			.filter(([clave]) => clave.startsWith(tipo))
			.map(([clave, valor]) => ({
				id: Number(clave.slice(1)),
				importe: parsearNumeroDecimal(valor) ?? 0
			}))
			.filter(({ importe }) => importe > 0);
	return {
		imputaciones: de('p').map(({ id, importe }) => ({ pedido_id: id, importe })),
		facturas: de('f').map(({ id, importe }) => ({ factura_id: id, importe }))
	};
}
