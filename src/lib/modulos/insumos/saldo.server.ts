import { sql } from 'drizzle-orm';
import { movimientos_insumos } from '#lib/server/db/schema/index.ts';

export const saldoMovimientos =
	sql<number>`COALESCE(SUM(CASE WHEN ${movimientos_insumos.tipo} IN ('ingreso', 'ajuste_entrada', 'transferencia_entrada') THEN ${movimientos_insumos.cantidad} ELSE -${movimientos_insumos.cantidad} END), 0)`.mapWith(
		Number
	);
