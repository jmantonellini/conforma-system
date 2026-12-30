import { DB_NAME } from '$app/env/private';
import { sql } from 'drizzle-orm';
import { comoSistema, conEmpresa } from './contexto';
import { db, type Tx } from './index';
import {
	contactos,
	depositos,
	empleados,
	empresas,
	insumos,
	proveedores,
	roles,
	tipos_insumo,
	unidades_medida,
	usuarios
} from './schema';

class Deshacer extends Error {}

const primera = <T>(filas: T[]) => filas[0];
let secuencia = 0;
const unico = (prefijo: string) => `${prefijo}-${process.pid}-${++secuencia}`;

const usarEmpresa = (tx: Tx, empresaId: number) =>
	tx.execute(sql`select set_config('app.empresa_id', ${String(empresaId)}, true)`);

export async function crearEmpresaDePrueba(tx: Tx) {
	const { id } = primera(
		await tx
			.insert(empresas)
			.values({ razon_social: unico('Empresa') })
			.returning({ id: empresas.id })
	);
	await usarEmpresa(tx, id);
	const rol = primera(await tx.insert(roles).values({ nombre: 'admin' }).returning());
	const empleado = primera(
		await tx.insert(empleados).values({ nombre: 'Ana', apellido: 'Paz' }).returning()
	);
	const usuario = primera(
		await tx
			.insert(usuarios)
			.values({
				username: unico('usuario'),
				password_hash: '-',
				rol_id: rol.id,
				empleado_id: empleado.id
			})
			.returning()
	);
	const deposito = primera(
		await tx
			.insert(depositos)
			.values({ codigo: 'CEN', nombre: 'Central', predeterminado: true })
			.returning()
	);
	const cliente = primera(
		await tx.insert(contactos).values({ razon_social: 'Banco', es_cliente: true }).returning()
	);
	return { id, empleado, usuario, deposito, cliente };
}

export async function comoSede<T>(tx: Tx, sedeId: number, probar: () => Promise<T>) {
	const fijar = (valor: string) =>
		tx.execute(sql`select set_config('app.sede_id', ${valor}, true)`);
	await fijar(String(sedeId));
	const resultado = await probar();
	await fijar('');
	return resultado;
}

export type EmpresaDePrueba = Awaited<ReturnType<typeof crearEmpresaDePrueba>>;

export async function crearInsumoDePrueba(
	tx: Tx,
	valores: Partial<typeof insumos.$inferInsert> = {}
) {
	const codigo = unico('INS');
	const tipo = primera(
		await tx.insert(tipos_insumo).values({ codigo, nombre: codigo }).returning()
	);
	const unidad =
		valores.unidad_id ??
		primera(
			await tx
				.insert(unidades_medida)
				.values({ codigo, nombre: codigo, dimension: 'general' })
				.returning()
		).id;
	return primera(
		await tx
			.insert(insumos)
			.values({ codigo, nombre: codigo, tipo_id: tipo.id, unidad_id: unidad, ...valores })
			.returning()
	);
}

export async function crearProveedorDePrueba(tx: Tx) {
	const contacto = primera(
		await tx
			.insert(contactos)
			.values({ razon_social: unico('Proveedor') })
			.returning()
	);
	return primera(
		await tx
			.insert(proveedores)
			.values({ contacto_id: contacto.id, condiciones_pago: '30 días' })
			.returning()
	);
}

function exigirBaseDePrueba() {
	if (!DB_NAME?.toLowerCase().includes('test')) {
		throw new Error('Los tests con base solo corren sobre TEST_DATABASE_URL');
	}
}

async function borrarEmpresaDePrueba(empresaId: number) {
	await db.transaction(async (tx) => {
		await tx.execute(sql`set local session_replication_role = replica`);
		const { rows } = await tx.execute<{ tabla: string }>(sql`
			select table_name as tabla from information_schema.columns
			join information_schema.tables using (table_schema, table_name)
			where table_schema = 'public' and column_name = 'empresa_id' and table_type = 'BASE TABLE'`);
		for (const { tabla } of rows) {
			await tx.execute(sql`delete from ${sql.identifier(tabla)} where empresa_id = ${empresaId}`);
		}
		await tx.execute(sql`delete from empresas where id = ${empresaId}`);
	});
}

export async function conDatosConfirmados(probar: (empresa: EmpresaDePrueba) => Promise<void>) {
	exigirBaseDePrueba();
	const empresa = await comoSistema(() => db.transaction((tx) => crearEmpresaDePrueba(tx)));
	try {
		await conEmpresa(empresa.id, () => probar(empresa));
	} finally {
		await comoSistema(() => borrarEmpresaDePrueba(empresa.id));
	}
}

export async function conBaseDePrueba(
	probar: (contexto: { tx: Tx; empresa: EmpresaDePrueba; ajena: EmpresaDePrueba }) => Promise<void>
) {
	exigirBaseDePrueba();
	try {
		await db.transaction(async (tx) => {
			const ajena = await crearEmpresaDePrueba(tx);
			const empresa = await crearEmpresaDePrueba(tx);
			await tx.execute(sql`set local role conforma_app`);
			await conEmpresa(empresa.id, () => probar({ tx, empresa, ajena }));
			throw new Deshacer();
		});
	} catch (error) {
		if (!(error instanceof Deshacer)) throw error;
	}
}
