import * as v from 'valibot';
import { command, form, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { actualizarEmpresa, obtenerEmpresa } from '#lib/server/empresa.ts';
import {
	FLUJOS_ESTADO,
	categorias_productos,
	transiciones_estado
} from '#lib/server/db/schema/index.ts';
import { asc, eq } from 'drizzle-orm';
import { espacioOcupado } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { listarEstados } from '#lib/server/estados.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { toSlug } from '#lib/utils/ids.ts';
import {
	crearTransicionTx,
	eliminarEstadoTx,
	guardarEstadoTx,
	listarTransicionesTx
} from './estados.server';
import { esColorHex } from '#lib/utils/color-marca.ts';

const idSchema = v.object({ id: v.number() });

export const getCategoriasProductoAdmin = query(async () =>
	db.select().from(categorias_productos).orderBy(asc(categorias_productos.nombre))
);

const EmpresaConfigSchema = v.object({
	razon_social: v.pipe(v.string(), v.trim(), v.nonEmpty()),
	cuit: v.optional(v.string()),
	direccion: v.optional(v.string()),
	telefono: v.optional(v.string()),
	email: v.optional(v.string())
});

export const getConfiguracionEmpresa = query(async () => {
	return (await obtenerEmpresa()) ?? { id: 0, razon_social: '', logo_key: null, color_marca: null };
});

export const getEspacioOcupado = query(async () => {
	await requirePermission('configuracion', 'view');
	return espacioOcupado();
});

export const actualizarConfiguracionEmpresa = form(EmpresaConfigSchema, async (data) => {
	await requirePermission('configuracion', 'edit');
	const config = await actualizarEmpresa(data);
	getConfiguracionEmpresa().refresh();
	return config;
});

export const actualizarColorMarca = command(
	v.nullable(v.pipe(v.string(), v.check(esColorHex, 'Elegí un color válido'))),
	async (color_marca) => {
		await requirePermission('configuracion', 'edit');
		await actualizarEmpresa({ color_marca });
		getConfiguracionEmpresa().refresh();
	}
);

export const crearCategoriaProducto = command(
	v.object({
		nombre: v.pipe(v.string(), v.trim(), v.nonEmpty()),
		descripcion: v.optional(v.string())
	}),
	async (data) => {
		await requirePermission('configuracion', 'edit');
		const [categoria] = await db
			.insert(categorias_productos)
			.values({ ...data, slug: toSlug(data.nombre) })
			.onConflictDoNothing({
				target: [categorias_productos.empresa_id, categorias_productos.nombre]
			})
			.returning();
		getCategoriasProductoAdmin().refresh();
		return { creada: Boolean(categoria) };
	}
);

export const actualizarCategoriaProducto = command(
	v.object({
		id: v.number(),
		nombre: v.pipe(v.string(), v.trim(), v.nonEmpty()),
		descripcion: v.optional(v.string())
	}),
	async ({ id, ...data }) => {
		await requirePermission('configuracion', 'edit');
		const [categoria] = await db
			.update(categorias_productos)
			.set({ ...data, slug: toSlug(data.nombre) })
			.where(eq(categorias_productos.id, id))
			.returning();
		getCategoriasProductoAdmin().refresh();
		return categoria;
	}
);

export const eliminarCategoriaProducto = command(idSchema, async ({ id }) => {
	await requirePermission('configuracion', 'edit');
	await db.delete(categorias_productos).where(eq(categorias_productos.id, id));
	getCategoriasProductoAdmin().refresh();
	return { success: true };
});

const flujoSchema = v.picklist(FLUJOS_ESTADO);

const estadoSchema = v.object({
	flujo: flujoSchema,
	nombre: v.pipe(v.string(), v.trim(), v.nonEmpty()),
	slug: v.pipe(v.string(), v.trim(), v.nonEmpty()),
	grupo: v.pipe(v.string(), v.trim(), v.nonEmpty()),
	orden: v.number(),
	color: v.optional(v.string()),
	es_final: v.optional(v.boolean(), false)
});

export const getEstadosAdmin = query(flujoSchema, async (flujo) => {
	await requirePermission('configuracion', 'view');
	return listarEstados(flujo);
});

export const getTransicionesEstadoAdmin = query(flujoSchema, async (flujo) => {
	await requirePermission('configuracion', 'view');
	return listarTransicionesTx(db, flujo);
});

export const guardarEstado = command(
	v.object({ id: v.optional(v.number()), ...estadoSchema.entries }),
	async (data) => {
		await requirePermission('configuracion', 'edit');
		const estado = await guardarEstadoTx(db, data);
		getEstadosAdmin(data.flujo).refresh();
		return estado;
	}
);

export const eliminarEstado = command(idSchema, async ({ id }) => {
	await requirePermission('configuracion', 'edit');
	const flujo = await eliminarEstadoTx(db, id);
	getEstadosAdmin(flujo).refresh();
	getTransicionesEstadoAdmin(flujo).refresh();
	return { success: true };
});

export const crearTransicionEstadoAdmin = command(
	v.object({ estado_origen_id: v.number(), estado_destino_id: v.number() }),
	async ({ estado_origen_id, estado_destino_id }) => {
		await requirePermission('configuracion', 'edit');
		const { flujo, transicion } = await crearTransicionTx(db, estado_origen_id, estado_destino_id);
		getTransicionesEstadoAdmin(flujo).refresh();
		return transicion;
	}
);

export const eliminarTransicionEstadoAdmin = command(
	v.object({ id: v.number(), flujo: flujoSchema }),
	async ({ id, flujo }) => {
		await requirePermission('configuracion', 'edit');
		await db.delete(transiciones_estado).where(eq(transiciones_estado.id, id));
		getTransicionesEstadoAdmin(flujo).refresh();
		return { success: true };
	}
);
