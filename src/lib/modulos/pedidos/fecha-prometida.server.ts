import { sql } from 'drizzle-orm';
import { pedidos } from '#lib/server/db/schema/index.ts';
import { ZONA_HORARIA } from '#lib/modulos/reportes/periodos.ts';

export const diaPrometido = sql`(${pedidos.fecha_entrega_prometida} at time zone case
	when (${pedidos.fecha_entrega_prometida} at time zone 'UTC')::time = '00:00' then 'UTC'
	else ${ZONA_HORARIA}
end)::date`;
