import { error } from '@sveltejs/kit';
import { and, count, eq, gte, isNull, lt, type SQL } from 'drizzle-orm';
import { query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { estados, pedidos } from '#lib/server/db/schema/index.ts';
import { tienePermiso, usuarioDeSesion } from '#lib/server/auth/permissions.ts';

async function contarPedidosAbiertos(filtro: SQL | undefined) {
	const [{ total }] = await db
		.select({ total: count() })
		.from(pedidos)
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(and(eq(estados.es_final, false), isNull(pedidos.fecha_entrega_real), filtro));
	return total;
}

export const getResumenInicio = query(async () => {
	const usuario = await usuarioDeSesion();
	if (!usuario) error(401, 'Sesión vencida');
	if (!(await tienePermiso(usuario, 'pedidos'))) return { entregasVencidas: 0, entregasSemana: 0 };

	const hoy = new Date();
	hoy.setHours(0, 0, 0, 0);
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
});
