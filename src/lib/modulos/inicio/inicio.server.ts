import { and, count, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { estados, pedidos } from '#lib/server/db/schema/index.ts';
import { diaPrometido } from '#lib/modulos/pedidos/fecha-prometida.server.ts';
import { fechaInput, sumarDias } from '#lib/utils/fechas.ts';

async function contarPedidosAbiertos(filtro: SQL | undefined) {
	const [{ total }] = await db
		.select({ total: count() })
		.from(pedidos)
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(and(eq(estados.es_final, false), isNull(pedidos.fecha_entrega_real), filtro));
	return total;
}

export async function resumenEntregas(ahora = new Date()) {
	const hoy = fechaInput(ahora);
	const enUnaSemana = sumarDias(hoy, 7);

	const [entregasVencidas, entregasSemana] = await Promise.all([
		contarPedidosAbiertos(sql`${diaPrometido} < ${hoy}::date`),
		contarPedidosAbiertos(
			sql`${diaPrometido} >= ${hoy}::date and ${diaPrometido} < ${enUnaSemana}::date`
		)
	]);

	return { entregasVencidas, entregasSemana };
}
