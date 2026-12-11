import * as v from 'valibot';
import { and, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { resolverPeriodo } from '$lib/utils/periodos';

const ZONA = 'America/Argentina/Buenos_Aires';

export function condicionPeriodo(columna: AnyColumn | SQL, valor: string | undefined) {
	const rango = valor ? resolverPeriodo(valor) : null;
	if (!rango) return undefined;
	return and(
		rango.desde
			? sql`${columna} >= (${rango.desde}::date)::timestamp at time zone ${ZONA}`
			: undefined,
		rango.hasta
			? sql`${columna} < (${rango.hasta}::date + 1)::timestamp at time zone ${ZONA}`
			: undefined
	);
}

export const textoLista = (texto: string | null) => (texto ?? '').split(',').filter(Boolean);

export const idsLista = (texto: string | null) =>
	textoLista(texto)
		.map(Number)
		.filter((id) => Number.isInteger(id) && id > 0);

export const direction = v.optional(v.picklist(['asc', 'desc']), 'asc');

export function ordenSegun<K extends string>(
	columnas: Record<K, (AnyColumn | SQL)[]>,
	clave: K | undefined,
	sentido: 'asc' | 'desc'
) {
	if (!clave) return null;
	return columnas[clave].map(
		(columna) => sql`${columna} ${sql.raw(sentido === 'desc' ? 'desc' : 'asc')} nulls last`
	);
}
