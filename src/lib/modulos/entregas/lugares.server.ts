import { error } from '@sveltejs/kit';
import {
	and,
	asc,
	count,
	eq,
	ilike,
	inArray,
	ne,
	sql,
	type AnyColumn,
	type SQL
} from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	contactos,
	depositos,
	empleados,
	lugar_responsables,
	lugares,
	ordenes_entrega,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { enSedePropia } from '#lib/server/db/sede.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { ordenSegun } from '#lib/server/listados.ts';
import { palabrasBusqueda } from '#lib/utils/busqueda.ts';
import { lugarAccesible, type AccesoEntregas } from './acceso.server';
import type { FiltrosLugares, ORDEN_LUGARES } from './filtros';
import type { DatosLugar } from './lugares.schema';

const COLUMNAS_ORDEN: Record<(typeof ORDEN_LUGARES)[number], (AnyColumn | SQL)[]> = {
	nombre: [sql`lower(${lugares.nombre})`],
	cliente: [sql`lower(${contactos.razon_social})`],
	deposito: [sql`lower(${depositos.nombre})`]
};

export const nombreUsuario = sql<string>`coalesce(nullif(concat_ws(' ', ${empleados.nombre}, ${empleados.apellido}), ''), ${usuarios.username})`;

export const listarSupervisores = (ejecutor: Ejecutor = db) =>
	ejecutor
		.select({ id: usuarios.id, nombre: nombreUsuario })
		.from(usuarios)
		.leftJoin(empleados, eq(empleados.id, usuarios.empleado_id))
		.where(and(eq(usuarios.activo, true), enSedePropia(empleados.sede_id)))
		.orderBy(asc(nombreUsuario));

function condiciones(filtros: Partial<FiltrosLugares>, acceso: AccesoEntregas) {
	return and(
		lugarAccesible(lugares.id, acceso),
		...palabrasBusqueda(filtros.search ?? '').map((palabra) =>
			ilike(
				sql`concat_ws(' ', ${lugares.nombre}, ${contactos.razon_social}, ${lugares.direccion}, ${lugares.localidad})`,
				`%${palabra}%`
			)
		),
		filtros.estado ? eq(lugares.activo, filtros.estado === 'activos') : undefined,
		filtros.depositos?.length ? inArray(lugares.deposito_id, filtros.depositos) : undefined,
		filtros.responsables?.length
			? inArray(
					lugares.id,
					db
						.select({ id: lugar_responsables.lugar_id })
						.from(lugar_responsables)
						.where(inArray(lugar_responsables.usuario_id, filtros.responsables))
				)
			: undefined
	);
}

export async function listarLugares(
	filtros: Partial<FiltrosLugares> & { limit?: number },
	acceso: AccesoEntregas,
	ejecutor: Ejecutor = db
) {
	const { page = 1, limit = 50 } = filtros;
	const where = condiciones(filtros, acceso);
	const filas = await ejecutor
		.select({
			id: lugares.id,
			nombre: lugares.nombre,
			contacto_id: lugares.contacto_id,
			cliente: contactos.razon_social,
			deposito_id: lugares.deposito_id,
			deposito: depositos.nombre,
			direccion: lugares.direccion,
			localidad: lugares.localidad,
			provincia: lugares.provincia,
			latitud: lugares.latitud,
			longitud: lugares.longitud,
			observaciones: lugares.observaciones,
			activo: lugares.activo
		})
		.from(lugares)
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.innerJoin(depositos, eq(depositos.id, lugares.deposito_id))
		.where(where)
		.orderBy(
			...(ordenSegun(COLUMNAS_ORDEN, filtros.sort ?? 'nombre', filtros.direction ?? 'asc') ?? []),
			asc(lugares.id)
		)
		.limit(limit)
		.offset((page - 1) * limit);
	const [{ total }] = await ejecutor
		.select({ total: count() })
		.from(lugares)
		.innerJoin(contactos, eq(contactos.id, lugares.contacto_id))
		.where(where);
	const responsables = filas.length
		? await ejecutor
				.select({
					lugar_id: lugar_responsables.lugar_id,
					id: usuarios.id,
					nombre: nombreUsuario
				})
				.from(lugar_responsables)
				.innerJoin(usuarios, eq(usuarios.id, lugar_responsables.usuario_id))
				.leftJoin(empleados, eq(empleados.id, usuarios.empleado_id))
				.where(
					inArray(
						lugar_responsables.lugar_id,
						filas.map((fila) => fila.id)
					)
				)
				.orderBy(asc(nombreUsuario))
		: [];
	const porLugar = Map.groupBy(responsables, (responsable) => responsable.lugar_id);
	return {
		data: filas.map((fila) => ({
			...fila,
			responsables: (porLugar.get(fila.id) ?? []).map(({ id, nombre }) => ({ id, nombre }))
		})),
		total,
		totalPages: Math.ceil(total / limit),
		currentPage: page
	};
}

async function verificarReferenciasTx(
	tx: Tx,
	datos: DatosLugar,
	actual: { contacto_id: number; deposito_id: number } | undefined,
	responsablesActuales: number[]
) {
	const [cliente] = await tx
		.select({ activo: contactos.activo })
		.from(contactos)
		.where(eq(contactos.id, datos.contacto_id))
		.limit(1);
	if (!cliente || (!cliente.activo && actual?.contacto_id !== datos.contacto_id)) {
		error(400, 'Elegí un cliente activo');
	}
	const [deposito] = await tx
		.select({ activo: depositos.activo })
		.from(depositos)
		.where(eq(depositos.id, datos.deposito_id))
		.for('share')
		.limit(1);
	if (!deposito || (!deposito.activo && datos.activo)) error(400, 'Elegí un depósito activo');
	if (!datos.responsables.length) return;
	const encontrados = await tx
		.select({ id: usuarios.id, activo: usuarios.activo })
		.from(usuarios)
		.where(inArray(usuarios.id, datos.responsables));
	const validos = encontrados.filter(
		(usuario) => usuario.activo || responsablesActuales.includes(usuario.id)
	);
	if (validos.length !== datos.responsables.length) error(400, 'Elegí supervisores activos');
}

async function exigirMismaSedeTx(tx: Tx, lugarId: number, anterior: number, nuevo: number) {
	const encontrados = await tx
		.select({ id: depositos.id, sede_id: depositos.sede_id })
		.from(depositos)
		.where(inArray(depositos.id, [anterior, nuevo]));
	const sedeDe = (id: number) => encontrados.find((deposito) => deposito.id === id)?.sede_id;
	if (sedeDe(anterior) === sedeDe(nuevo)) return;
	const [usado] = await tx
		.select({ id: ordenes_entrega.id })
		.from(ordenes_entrega)
		.where(eq(ordenes_entrega.lugar_id, lugarId))
		.limit(1);
	if (usado) {
		error(
			400,
			'El lugar ya tiene entregas de su sede actual. Desactivalo y creá uno nuevo con el depósito de la otra sede'
		);
	}
}

export async function guardarLugarTx(tx: Tx, datos: DatosLugar) {
	const { id, responsables, coordenadas, ...campos } = datos;
	const [actual] = id
		? await tx
				.select({ contacto_id: lugares.contacto_id, deposito_id: lugares.deposito_id })
				.from(lugares)
				.where(eq(lugares.id, id))
				.for('update')
				.limit(1)
		: [];
	if (id && !actual) error(404, 'Lugar no encontrado');
	const previos = id
		? (
				await tx
					.select({ id: lugar_responsables.usuario_id })
					.from(lugar_responsables)
					.where(eq(lugar_responsables.lugar_id, id))
			).map((responsable) => responsable.id)
		: [];
	await verificarReferenciasTx(tx, datos, actual, previos);
	if (id && actual.deposito_id !== datos.deposito_id) {
		await exigirMismaSedeTx(tx, id, actual.deposito_id, datos.deposito_id);
	}

	const [repetido] = await tx
		.select({ id: lugares.id })
		.from(lugares)
		.where(
			and(
				eq(lugares.contacto_id, datos.contacto_id),
				eq(sql`lower(${lugares.nombre})`, sql`lower(${datos.nombre})`),
				id ? ne(lugares.id, id) : undefined
			)
		)
		.limit(1);
	if (repetido) error(400, `Ese cliente ya tiene un lugar llamado ${datos.nombre}`);

	const valores = {
		...campos,
		latitud: coordenadas?.latitud ?? null,
		longitud: coordenadas?.longitud ?? null
	};
	const [lugar] = id
		? await tx
				.update(lugares)
				.set({ ...valores, updated_at: new Date() })
				.where(eq(lugares.id, id))
				.returning({ id: lugares.id })
		: await tx.insert(lugares).values(valores).returning({ id: lugares.id });

	const quitados = previos.filter((usuario) => !responsables.includes(usuario));
	const nuevos = responsables.filter((usuario) => !previos.includes(usuario));
	if (quitados.length) {
		await tx
			.delete(lugar_responsables)
			.where(
				and(
					eq(lugar_responsables.lugar_id, lugar.id),
					inArray(lugar_responsables.usuario_id, quitados)
				)
			);
	}
	if (nuevos.length) {
		await tx
			.insert(lugar_responsables)
			.values(nuevos.map((usuario_id) => ({ lugar_id: lugar.id, usuario_id })));
	}
	return lugar.id;
}

export async function eliminarLugarTx(tx: Tx, id: number) {
	const [usado] = await tx
		.select({ id: ordenes_entrega.id })
		.from(ordenes_entrega)
		.where(eq(ordenes_entrega.lugar_id, id))
		.limit(1);
	if (usado) error(400, 'El lugar tiene órdenes de entrega: desactivalo en lugar de eliminarlo');
	await tx.delete(lugares).where(eq(lugares.id, id));
}
