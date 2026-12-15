import { sql } from 'drizzle-orm';
import { SENTRY_RELEASE } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';

export async function GET() {
	const inicio = performance.now();
	const version = SENTRY_RELEASE?.slice(0, 7) || 'local';
	try {
		await db.execute(sql`select 1`);
		return Response.json(
			{ estado: 'ok', version, db_ms: Math.round(performance.now() - inicio) },
			{ headers: { 'cache-control': 'no-store' } }
		);
	} catch (error) {
		console.error('[salud] Base de datos no disponible', error);
		return Response.json(
			{ estado: 'error', version, detalle: 'base de datos no disponible' },
			{ status: 503, headers: { 'cache-control': 'no-store' } }
		);
	}
}
