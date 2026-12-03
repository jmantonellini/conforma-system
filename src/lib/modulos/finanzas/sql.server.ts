import { getTableName, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

export const ref = (columna: PgColumn) =>
	sql`${sql.identifier(getTableName(columna.table))}.${sql.identifier(columna.name)}`;
