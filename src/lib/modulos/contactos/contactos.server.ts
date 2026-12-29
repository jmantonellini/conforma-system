import { error } from '@sveltejs/kit';
import { and, asc, count, desc, eq, exists, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type * as v from 'valibot';
import { db, type Tx } from '#lib/server/db/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { ocultar } from '#lib/server/auth/permissions.ts';
import { contactos, estados, pedidos, proveedores } from '#lib/server/db/schema/index.ts';
import type {
	ContactoRapidoSchema,
	ContactoSchema,
	ContactoUpdateSchema,
	ImportarContactosSchema
} from './contactos.schema';

export async function listarContactosCliente({
	search,
	limit,
	soloDistribuidores = false
}: {
	search?: string;
	limit?: number;
	soloDistribuidores?: boolean;
}) {
	const condiciones: SQL[] = [eq(contactos.activo, true), eq(contactos.es_cliente, true)];
	if (soloDistribuidores) condiciones.push(eq(contactos.es_distribuidor, true));
	if (search?.trim()) {
		const tokens = search
			.trim()
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLowerCase()
			.split(/[^a-z0-9]+/)
			.filter(Boolean);
		const textoContacto = sql<string>`translate(lower(concat_ws(' ', coalesce(${contactos.razon_social}, ''), coalesce(${contactos.nombre}, ''), coalesce(${contactos.apellido}, ''), coalesce(${contactos.cuit}, ''), coalesce(${contactos.email}, ''), coalesce(${contactos.telefono}, ''))), 'áéíóúüñ', 'aeiouun')`;
		for (const token of tokens) {
			condiciones.push(sql<boolean>`${textoContacto} LIKE ${`%${token}%`}`);
		}
	}
	const where = and(...condiciones);
	const datosQuery = db.select().from(contactos).where(where).orderBy(contactos.razon_social);
	const [datos, [{ total }]] = await Promise.all([
		limit === undefined ? datosQuery : datosQuery.limit(limit),
		db.select({ total: count() }).from(contactos).where(where)
	]);
	return { data: datos, total };
}

export const sinCuentaComercial = <
	T extends { saldo_disponible: number | null; porcentaje_compensacion: number | null }
>(
	filas: T[],
	visible: boolean
) =>
	visible
		? filas
		: filas.map((fila) => ocultar(fila, ['saldo_disponible', 'porcentaje_compensacion']));

const tieneProveedor = exists(
	db
		.select({ id: proveedores.id })
		.from(proveedores)
		.where(eq(proveedores.contacto_id, contactos.id))
);

const resumenContacto = {
	id: contactos.id,
	razon_social: contactos.razon_social,
	telefono: contactos.telefono,
	email: contactos.email,
	cuit: contactos.cuit
};

const seleccionContactoBase = {
	id: contactos.id,
	razon_social: contactos.razon_social,
	cuit: contactos.cuit,
	dni: contactos.dni,
	email: contactos.email,
	telefono: contactos.telefono,
	pais: contactos.pais,
	provincia: contactos.provincia,
	ciudad: contactos.ciudad,
	codigo_postal: contactos.codigo_postal,
	calle: contactos.calle,
	numero: contactos.numero,
	piso: contactos.piso,
	departamento: contactos.departamento,
	activo: contactos.activo,
	created_at: contactos.created_at,
	updated_at: contactos.updated_at,
	es_cliente: contactos.es_cliente,
	es_distribuidor: contactos.es_distribuidor,
	nombre: contactos.nombre,
	apellido: contactos.apellido,
	porcentaje_compensacion: contactos.porcentaje_compensacion,
	saldo_disponible: contactos.saldo_disponible,
	es_proveedor: tieneProveedor
};

const esContactoCliente = (empresa: { es_cliente?: boolean; es_distribuidor?: boolean }) =>
	Boolean(empresa.es_cliente || empresa.es_distribuidor);

const construirCondicionContactoBase = ({
	search,
	rol = 'todos'
}: {
	search?: string;
	rol?: 'todos' | 'distribuidor' | 'cliente' | 'proveedor';
} = {}) => {
	const condiciones: SQL[] = [eq(contactos.activo, true)];

	if (search?.trim()) {
		const patron = `%${search.trim()}%`;
		condiciones.push(
			sql<boolean>`(
				${contactos.razon_social} ILIKE ${patron}
				OR ${contactos.apellido} ILIKE ${patron}
				OR ${contactos.nombre} ILIKE ${patron}
				OR ${contactos.cuit} ILIKE ${patron}
				OR ${contactos.dni} ILIKE ${patron}
				OR ${contactos.email} ILIKE ${patron}
			)`
		);
	}

	const filtrosRol: Partial<Record<typeof rol, SQL>> = {
		cliente: eq(contactos.es_cliente, true),
		distribuidor: eq(contactos.es_distribuidor, true),
		proveedor: tieneProveedor
	};
	const filtroRol = filtrosRol[rol];
	if (filtroRol) condiciones.push(filtroRol);

	return condiciones.length > 1 ? and(...condiciones) : condiciones[0];
};

export type FiltrosContactos = {
	search?: string;
	rol?: 'todos' | 'distribuidor' | 'cliente' | 'proveedor';
	sort?: 'razon_social' | 'cuit' | 'email' | 'created_at';
	direction?: 'asc' | 'desc';
	page?: number;
	limit?: number;
};

export async function listarContactos(
	ejecutor: Ejecutor,
	{
		search,
		rol = 'todos',
		sort = 'razon_social',
		direction = 'asc',
		page = 1,
		limit = 50
	}: FiltrosContactos,
	conImportes: boolean
) {
	const where = construirCondicionContactoBase({ search, rol });
	const columnaOrden = {
		razon_social: contactos.razon_social,
		cuit: contactos.cuit,
		email: contactos.email,
		created_at: contactos.created_at
	}[sort];
	const orden = direction === 'desc' ? desc(columnaOrden) : asc(columnaOrden);
	const [data, [{ total }]] = await Promise.all([
		ejecutor
			.select(seleccionContactoBase)
			.from(contactos)
			.where(where)
			.orderBy(orden)
			.limit(limit)
			.offset((page - 1) * limit),
		ejecutor.select({ total: count() }).from(contactos).where(where)
	]);
	return {
		data: sinCuentaComercial(data, conImportes),
		total,
		totalPages: Math.ceil(total / limit),
		currentPage: page
	};
}

export const proveedoresConContacto = (ejecutor: Ejecutor) =>
	ejecutor
		.select({
			id: proveedores.id,
			codigo: proveedores.codigo,
			contacto_nombre: proveedores.contacto_nombre,
			contacto_email: proveedores.contacto_email,
			contacto_telefono: proveedores.contacto_telefono,
			condiciones_pago: proveedores.condiciones_pago,
			activo: proveedores.activo,
			contacto_id: contactos.id,
			empresa: contactos.razon_social,
			cuit: contactos.cuit
		})
		.from(proveedores)
		.innerJoin(contactos, eq(proveedores.contacto_id, contactos.id))
		.orderBy(asc(contactos.razon_social));

export async function crearContactoRapidoTx(
	tx: Tx,
	{ razon_social, telefono, email, cuit }: v.InferOutput<typeof ContactoRapidoSchema>
) {
	const condiciones: SQL[] = [eq(contactos.razon_social, razon_social)];
	if (telefono) condiciones.push(ilike(contactos.telefono, `%${telefono}%`));
	if (email) condiciones.push(ilike(contactos.email, email));
	if (cuit?.trim()) condiciones.push(eq(contactos.cuit, cuit.trim()));

	const [existente] = await tx
		.select(resumenContacto)
		.from(contactos)
		.where(and(eq(contactos.activo, true), or(...condiciones)))
		.limit(1);
	if (existente) return { ...existente, reutilizado: true };

	const [nuevo] = await tx
		.insert(contactos)
		.values({
			razon_social,
			nombre: razon_social,
			telefono: telefono || null,
			email: email || null,
			cuit: cuit?.trim() || null,
			es_cliente: true,
			activo: true
		})
		.returning(resumenContacto);
	return { ...nuevo, reutilizado: false };
}

export async function crearContactoTx(
	tx: Tx,
	{
		rol,
		es_distribuidor,
		codigo,
		contacto_nombre,
		contacto_email,
		contacto_telefono,
		condiciones_pago,
		...datos
	}: v.InferOutput<typeof ContactoSchema>
) {
	const [contacto] = await tx
		.insert(contactos)
		.values({
			...datos,
			cuit: datos.cuit?.trim() || null,
			nombre: datos.nombre || null,
			apellido: datos.apellido || null,
			es_cliente: rol === 'cliente' || Boolean(es_distribuidor),
			es_distribuidor: Boolean(es_distribuidor)
		})
		.returning();

	if (rol === 'proveedor') {
		await tx.insert(proveedores).values({
			contacto_id: contacto.id,
			codigo,
			contacto_nombre,
			contacto_email,
			contacto_telefono,
			condiciones_pago
		});
	}
	return contacto;
}

async function proveedorDeContactoTx(tx: Tx, contactoId: number) {
	const [proveedor] = await tx
		.select({ id: proveedores.id })
		.from(proveedores)
		.where(eq(proveedores.contacto_id, contactoId))
		.limit(1);
	return proveedor;
}

async function guardarProveedorDeContactoTx(
	tx: Tx,
	contactoId: number,
	datos: Partial<typeof proveedores.$inferInsert>
) {
	const proveedor = await proveedorDeContactoTx(tx, contactoId);
	const valores = { ...datos, updated_at: new Date() };
	if (proveedor) {
		await tx.update(proveedores).set(valores).where(eq(proveedores.id, proveedor.id));
	} else {
		await tx.insert(proveedores).values({ ...valores, contacto_id: contactoId });
	}
}

export async function hayContactosConCuit(ejecutor: Ejecutor, cuits: (string | undefined)[]) {
	const buscados = cuits.flatMap((cuit) => cuit || []);
	if (!buscados.length) return false;
	const [existente] = await ejecutor
		.select({ id: contactos.id })
		.from(contactos)
		.where(inArray(contactos.cuit, buscados))
		.limit(1);
	return Boolean(existente);
}

export async function importarContactosTx(
	tx: Tx,
	filas: v.InferOutput<typeof ImportarContactosSchema>
) {
	for (const fila of filas) {
		const esCliente = fila.rol === 'cliente' || fila.es_distribuidor;
		const valores = {
			razon_social: fila.razon_social,
			nombre: fila.nombre || null,
			apellido: fila.apellido || null,
			cuit: fila.cuit || null,
			email: fila.email || null,
			telefono: fila.telefono || null,
			pais: fila.pais || null,
			provincia: fila.provincia || null,
			ciudad: fila.ciudad || null,
			codigo_postal: fila.codigo_postal || null,
			calle: fila.calle || null,
			numero: fila.numero || null,
			piso: fila.piso || null,
			departamento: fila.departamento || null,
			es_cliente: esCliente,
			es_distribuidor: fila.es_distribuidor,
			porcentaje_compensacion: fila.porcentaje_compensacion,
			saldo_disponible: fila.saldo_disponible,
			activo: true,
			updated_at: new Date()
		};
		const existente = fila.cuit
			? await tx
					.select({ id: contactos.id })
					.from(contactos)
					.where(eq(contactos.cuit, fila.cuit))
					.limit(1)
			: [];
		const [contacto] = existente.length
			? await tx.update(contactos).set(valores).where(eq(contactos.id, existente[0].id)).returning()
			: await tx
					.insert(contactos)
					.values({ ...valores, created_at: new Date() })
					.returning();

		if (fila.rol === 'proveedor') {
			await guardarProveedorDeContactoTx(tx, contacto.id, {
				codigo: fila.codigo_proveedor || null,
				contacto_nombre: fila.contacto_proveedor || null,
				condiciones_pago: fila.condiciones_pago || null
			});
		}
	}
}

export async function actualizarContactoTx(
	tx: Tx,
	{
		id,
		rol,
		codigo,
		contacto_nombre,
		contacto_email,
		contacto_telefono,
		condiciones_pago,
		...data
	}: v.InferOutput<typeof ContactoUpdateSchema>,
	conImportes: boolean
) {
	const contactoId = Number(id);
	const [existente] = await tx
		.select({ es_cliente: contactos.es_cliente, es_distribuidor: contactos.es_distribuidor })
		.from(contactos)
		.where(eq(contactos.id, contactoId))
		.limit(1);
	if (!existente) error(404, 'Contacto no encontrado');
	const esCliente = rol
		? rol === 'cliente' || Boolean(data.es_distribuidor)
		: (data.es_cliente ?? (esContactoCliente(data) || Boolean(existente.es_cliente)));
	const [contacto] = await tx
		.update(contactos)
		.set({
			...data,
			...(conImportes ? {} : { saldo_disponible: undefined }),
			...(data.cuit !== undefined ? { cuit: data.cuit.trim() || null } : {}),
			es_cliente: esCliente,
			es_distribuidor: Boolean(data.es_distribuidor),
			updated_at: new Date()
		})
		.where(eq(contactos.id, contactoId))
		.returning();

	if (rol === 'proveedor') {
		await guardarProveedorDeContactoTx(tx, contactoId, {
			codigo: codigo || null,
			contacto_nombre: contacto_nombre || null,
			contacto_email: contacto_email || null,
			contacto_telefono: contacto_telefono || null,
			condiciones_pago: condiciones_pago || null
		});
	} else {
		const proveedor = await proveedorDeContactoTx(tx, contactoId);
		if (proveedor) await tx.delete(proveedores).where(eq(proveedores.id, proveedor.id));
	}
	return contacto;
}

export async function desactivarContacto(ejecutor: Ejecutor, id: number) {
	await ejecutor
		.update(contactos)
		.set({ activo: false, updated_at: new Date() })
		.where(eq(contactos.id, id));
}

export async function contactoPorId(ejecutor: Ejecutor, id: number, conImportes: boolean) {
	const [contacto] = await ejecutor.select().from(contactos).where(eq(contactos.id, id)).limit(1);
	if (!contacto) error(404, 'Contacto no encontrado');
	const [proveedor] = await ejecutor
		.select()
		.from(proveedores)
		.where(eq(proveedores.contacto_id, id))
		.limit(1);
	return {
		...contacto,
		saldo_disponible: conImportes ? contacto.saldo_disponible : null,
		proveedor: proveedor ?? null
	};
}

export async function pedidosDeContacto(
	ejecutor: Ejecutor,
	contactoId: number,
	conImportes: boolean
) {
	const filas = await ejecutor
		.select({
			id: pedidos.id,
			numero_pedido: pedidos.numero_pedido,
			fecha_pedido: pedidos.fecha_pedido,
			precio_total: pedidos.precio_total,
			moneda: pedidos.moneda,
			estado: estados.nombre,
			estado_color: estados.color
		})
		.from(pedidos)
		.leftJoin(estados, eq(pedidos.estado_id, estados.id))
		.where(eq(pedidos.contacto_id, contactoId))
		.orderBy(sql`${pedidos.fecha_pedido} DESC`);
	if (conImportes) return filas;
	return filas.map((pedido) => ({ ...pedido, precio_total: null }));
}
