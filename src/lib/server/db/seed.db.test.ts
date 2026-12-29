import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { conBaseDePrueba } from './prueba';
import { usuarios } from './schema';

const alta = readFileSync('src/lib/server/db/seed.sql', 'utf8').match(
	/INSERT INTO usuarios [^;]+;/
)![0];

it('el seed crea al admin solo si no hay ningún usuario', () =>
	conBaseDePrueba(async ({ tx }) => {
		await tx.execute(sql`reset role`);
		await tx.execute(sql`set local session_replication_role = replica`);
		const admin = () => tx.select().from(usuarios).where(eq(usuarios.id, 1));

		await tx.delete(usuarios).where(eq(usuarios.id, 1));
		await tx.execute(sql.raw(alta));
		expect(await admin()).toHaveLength(0);

		await tx.delete(usuarios);
		await tx.execute(sql.raw(alta));
		expect(await admin()).toMatchObject([{ username: 'admin' }]);
	}));
