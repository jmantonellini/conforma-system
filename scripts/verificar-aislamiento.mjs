import 'dotenv/config';
import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL es obligatorio');

const ROL = 'conforma_app';
const cliente = new pg.Client({ connectionString: process.env.DATABASE_URL });
const fallas = [];
const fallar = (mensaje) => fallas.push(mensaje);

const contar = async (tabla) =>
	Number((await cliente.query(`SELECT count(*) AS n FROM "${tabla}"`)).rows[0].n);

async function comoEmpresa(empresa, fn, sede = '') {
	await cliente.query(`SET LOCAL ROLE ${ROL}`);
	await cliente.query(`SELECT set_config('app.empresa_id', $1, true)`, [String(empresa ?? '')]);
	await cliente.query(`SELECT set_config('app.sede_id', $1, true)`, [String(sede)]);
	try {
		return await fn();
	} finally {
		await cliente.query('RESET ROLE');
		await cliente.query(
			`SELECT set_config('app.empresa_id', '', true), set_config('app.sede_id', '', true)`
		);
	}
}

async function debeFallar(descripcion, sentencia, valores) {
	await cliente.query('SAVEPOINT intento');
	try {
		await cliente.query(sentencia, valores);
		fallar(descripcion);
	} catch {
		return;
	} finally {
		await cliente.query('ROLLBACK TO SAVEPOINT intento');
	}
}

await cliente.connect();
try {
	const { rows: tablas } = await cliente.query(`
		SELECT c.relname AS tabla, c.relrowsecurity AS rls,
			EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.relname AND p.policyname = 'aislamiento_empresa') AS politica
		FROM pg_class c
		JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
		JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'empresa_id' AND NOT a.attisdropped
		WHERE c.relkind = 'r'
		ORDER BY c.relname`);

	for (const { tabla, rls, politica } of tablas) {
		if (!rls) fallar(`${tabla}: sin row level security`);
		if (!politica) fallar(`${tabla}: sin política aislamiento_empresa`);
	}

	const { rows: sinPermiso } = await cliente.query(
		`SELECT c.relname AS tablename FROM pg_class c
		JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
		WHERE c.relkind = 'r' AND NOT has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE')`,
		[ROL]
	);
	for (const { tablename } of sinPermiso) fallar(`${tablename}: ${ROL} sin permisos`);

	await cliente.query('BEGIN');
	const empresaA = Number((await cliente.query('SELECT min(id) AS id FROM empresas')).rows[0].id);
	const empresaB = Number(
		(
			await cliente.query(
				`INSERT INTO empresas (razon_social) VALUES ('Verificación de aislamiento') RETURNING id`
			)
		).rows[0].id
	);

	const esperadoA = {};
	for (const { tabla } of tablas) {
		esperadoA[tabla] = Number(
			(
				await cliente.query(`SELECT count(*) AS n FROM "${tabla}" WHERE empresa_id = $1`, [
					empresaA
				])
			).rows[0].n
		);
	}

	await comoEmpresa(empresaB, async () => {
		const actual = Number((await cliente.query('SELECT empresa_actual() AS id')).rows[0].id);
		if (actual !== empresaB) fallar(`empresa_actual() devolvió ${actual} en vez de ${empresaB}`);
		for (const { tabla } of tablas) {
			const visibles = await contar(tabla);
			if (visibles) fallar(`${tabla}: la empresa B ve ${visibles} filas ajenas`);
			const { rowCount } = await cliente.query(
				`UPDATE "${tabla}" SET empresa_id = empresa_id WHERE empresa_id = $1`,
				[empresaA]
			);
			if (rowCount) fallar(`${tabla}: la empresa B modificó ${rowCount} filas ajenas`);
		}
		const { rows } = await cliente.query(
			`INSERT INTO feedback (mensaje) VALUES ('prueba') RETURNING empresa_id`
		);
		if (Number(rows[0].empresa_id) !== empresaB) fallar('feedback: el alta no tomó la empresa B');
		await debeFallar(
			'feedback: la empresa B pudo insertar filas de la empresa A',
			`INSERT INTO feedback (empresa_id, mensaje) VALUES ($1, 'intruso')`,
			[empresaA]
		);
	});

	await comoEmpresa(empresaA, async () => {
		for (const { tabla } of tablas) {
			const visibles = await contar(tabla);
			if (visibles !== esperadoA[tabla])
				fallar(`${tabla}: la empresa A ve ${visibles} filas de ${esperadoA[tabla]}`);
		}
	});

	const { rows: porSede } = await cliente.query(
		`SELECT tablename AS tabla, permissive FROM pg_policies WHERE policyname = 'limite_sede'`
	);
	if (!porSede.length) fallar('ninguna tabla limita por sede');
	for (const { tabla, permissive } of porSede) {
		if (permissive !== 'RESTRICTIVE') fallar(`${tabla}: la política limite_sede no restringe`);
	}
	await comoEmpresa(
		empresaA,
		async () => {
			for (const { tabla } of porSede.filter(({ tabla }) => tabla !== 'adjuntos')) {
				const visibles = await contar(tabla);
				if (visibles) fallar(`${tabla}: un usuario sin sede ve ${visibles} filas`);
			}
		},
		0
	);

	await comoEmpresa(null, async () => {
		for (const { tabla } of tablas) {
			const visibles = await contar(tabla);
			if (visibles) fallar(`${tabla}: sin sesión se ven ${visibles} filas`);
		}
		await debeFallar(
			'feedback: sin sesión se pudo insertar',
			`INSERT INTO feedback (mensaje) VALUES ('anonimo')`
		);
	});

	await cliente.query('ROLLBACK');

	console.log(`[aislamiento] ${tablas.length} tablas revisadas.`);
	if (fallas.length) {
		for (const falla of fallas) console.error(`[aislamiento] ✗ ${falla}`);
		process.exitCode = 1;
	} else {
		console.log('[aislamiento] ✓ Ninguna empresa ve ni modifica datos de otra.');
	}
} catch (error) {
	await cliente.query('ROLLBACK').catch(() => {});
	throw error;
} finally {
	await cliente.end();
}
