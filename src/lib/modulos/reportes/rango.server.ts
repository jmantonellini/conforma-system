import { sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { ZONA_HORARIA, type Agrupacion, type Rango } from './periodos';

export const enRango = (columna: PgColumn, { desde, hasta }: Rango) =>
	sql`(${columna} AT TIME ZONE ${ZONA_HORARIA})::date BETWEEN ${desde}::date AND ${hasta}::date`;

export const grupoDe = (columna: PgColumn, agrupacion: Agrupacion) =>
	sql<string>`to_char(date_trunc(${agrupacion}, ${columna} AT TIME ZONE ${ZONA_HORARIA}), 'YYYY-MM-DD')`;
