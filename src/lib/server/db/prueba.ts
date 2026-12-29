import { DB_NAME } from '$app/env/private';
import { sql } from 'drizzle-orm';
import { conEmpresa } from './contexto';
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

export async function conBaseDePrueba(
	probar: (contexto: { tx: Tx; empresa: EmpresaDePrueba; ajena: EmpresaDePrueba }) => Promise<void>
) {
	if (!DB_NAME?.toLowerCase().includes('test')) {
		throw new Error('Los tests con base solo corren sobre TEST_DATABASE_URL');
	}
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
