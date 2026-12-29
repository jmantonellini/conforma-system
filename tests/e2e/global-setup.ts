import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export default async function globalSetup() {
	const connectionString = process.env.TEST_DATABASE_URL;
	if (!connectionString) return;

	const databaseUrl = new URL(connectionString);
	const databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
	if (!databaseName.toLowerCase().includes('test')) {
		throw new Error('TEST_DATABASE_URL must point to a database with "test" in its name.');
	}
	if (databaseUrl.hostname !== 'localhost' && databaseUrl.hostname !== '127.0.0.1') {
		throw new Error('E2E tests may only connect to a loopback test database.');
	}

	for (const script of ['db:migrate', 'db:seed']) {
		const resultado = spawnSync('pnpm', [script], {
			stdio: 'inherit',
			env: { ...process.env, DATABASE_URL: connectionString }
		});
		if (resultado.status !== 0) throw new Error(`Could not run ${script} on the E2E database.`);
	}

	const { Client } = await import('pg');
	const bcrypt = await import('bcryptjs');
	const client = new Client({ connectionString });
	await client.connect();

	try {
		await client.query(
			"SELECT set_config('app.empresa_id', (SELECT min(id) FROM empresas)::text, false)"
		);
		const { rows } = await client.query<{ id: number }>(
			`SELECT id FROM roles WHERE nombre = 'admin' AND empresa_id = empresa_actual()`
		);
		const adminRoleId = rows[0].id;
		const passwordHash = await bcrypt.hash('e2e-test-password', 4);

		const { rows: users } = await client.query<{ id: number }>(
			`INSERT INTO usuarios (username, password_hash, rol_id, activo, es_plataforma)
			 VALUES ('e2e-admin', $1, $2, true, true)
			 ON CONFLICT (username) DO UPDATE
			 SET password_hash = EXCLUDED.password_hash, rol_id = EXCLUDED.rol_id, activo = true, es_plataforma = true
			 RETURNING id`,
			[passwordHash, adminRoleId]
		);
		await client.query(
			"DELETE FROM sesiones WHERE user_id = (SELECT id FROM usuarios WHERE username = 'e2e-admin')"
		);
		await client.query(
			`INSERT INTO sesiones (id, user_id, expires_at)
			 VALUES ('e2e-test-session', $1, NOW() + INTERVAL '1 day')
			 ON CONFLICT (id) DO UPDATE SET user_id = EXCLUDED.user_id, expires_at = EXCLUDED.expires_at`,
			[users[0].id]
		);
		await client.query(
			"DELETE FROM cotizaciones WHERE contacto_id IN (SELECT id FROM contactos WHERE razon_social LIKE 'E2E %')"
		);
		await client.query("DELETE FROM contactos WHERE razon_social LIKE 'E2E %'");
		await client.query(
			"INSERT INTO contactos (razon_social, es_cliente) VALUES ('E2E Cliente', true)"
		);
		await client.query(readFileSync(new URL('./datos-humo.sql', import.meta.url), 'utf8'));
	} finally {
		await client.end();
	}
}
