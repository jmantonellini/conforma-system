import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';
import { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } from '$app/env/private';
import { claveContexto, contextoActual, sentenciaContexto, type ContextoEmpresa } from './contexto';

pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);

const contextoDeCliente = new WeakMap<pg.PoolClient, string>();

async function prepararCliente(cliente: pg.PoolClient, contexto: ContextoEmpresa) {
	const clave = claveContexto(contexto);
	if ((contextoDeCliente.get(cliente) ?? 'sistema') === clave) return;
	contextoDeCliente.delete(cliente);
	await cliente.query(sentenciaContexto(contexto));
	contextoDeCliente.set(cliente, clave);
}

type Liberar = (error?: Error | boolean) => void;
type AlConectar = (error: Error | undefined, cliente?: pg.PoolClient, liberar?: Liberar) => void;

class PoolPorEmpresa extends pg.Pool {
	connect(): Promise<pg.PoolClient>;
	connect(callback: AlConectar): void;
	connect(callback?: AlConectar): Promise<pg.PoolClient> | void {
		const contexto = contextoActual();
		if (!callback) {
			return super.connect().then(async (cliente) => {
				try {
					await prepararCliente(cliente, contexto);
					return cliente;
				} catch (error) {
					cliente.release(error as Error);
					throw error;
				}
			});
		}
		super.connect((error, cliente, liberar) => {
			if (error || !cliente) return callback(error, cliente, liberar);
			prepararCliente(cliente, contexto).then(
				() => callback(undefined, cliente, liberar),
				(fallo: Error) => {
					liberar(fallo);
					callback(fallo);
				}
			);
		});
	}
}

const pool = new PoolPorEmpresa({
	host: DB_HOST || 'localhost',
	port: parseInt(DB_PORT || '5432'),
	user: DB_USER || 'postgres',
	password: DB_PASSWORD || 'postgres',
	database: DB_NAME || 'erp_db',
	connectionTimeoutMillis: 30_000
});

export const db = drizzle(pool, { schema });

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function secuencial<T extends unknown[]>(
	...pasos: { [K in keyof T]: () => PromiseLike<T[K]> }
): Promise<T> {
	const resultados: unknown[] = [];
	for (const paso of pasos) resultados.push(await paso());
	return resultados as T;
}
