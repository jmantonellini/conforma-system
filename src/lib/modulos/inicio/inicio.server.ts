import { and, count, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { estados, pedidos } from '#lib/server/db/schema/index.ts';
import { ZONA_HORARIA } from '#lib/modulos/reportes/periodos.ts';
import { fechaInput, sumarDias } from '#lib/utils/fechas.ts';

const diaPrometido = sql`(${pedidos.fecha_entrega_prometida} at time zone case
	when (${pedidos.fecha_entrega_prometida} at time zone 'UTC')::time = '00:00' then 'UTC'
	else ${ZONA_HORARIA}
end)::date`;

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
