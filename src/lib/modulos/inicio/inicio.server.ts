import { and, count, eq, gte, isNull, lt, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { estados, pedidos } from '#lib/server/db/schema/index.ts';
import { fechaInput } from '#lib/utils/fechas.ts';

async function contarPedidosAbiertos(filtro: SQL | undefined) {
	const [{ total }] = await db
		.select({ total: count() })
		.from(pedidos)
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(and(eq(estados.es_final, false), isNull(pedidos.fecha_entrega_real), filtro));
	return total;
}

export async function resumenEntregas(ahora = new Date()) {
	const hoy = new Date(`${fechaInput(ahora)}T00:00:00-03:00`);
	const enUnaSemana = new Date(hoy.getTime() + 7 * 86_400_000);

	const [entregasVencidas, entregasSemana] = await Promise.all([
		contarPedidosAbiertos(lt(pedidos.fecha_entrega_prometida, hoy)),
		contarPedidosAbiertos(
			and(
				gte(pedidos.fecha_entrega_prometida, hoy),
				lt(pedidos.fecha_entrega_prometida, enUnaSemana)
			)
		)
	]);

	return { entregasVencidas, entregasSemana };
}
