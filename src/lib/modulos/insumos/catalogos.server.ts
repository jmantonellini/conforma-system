import { error } from '@sveltejs/kit';
import { eq, ilike, or } from 'drizzle-orm';
import { secuencial, type Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import {
	categorias_insumos,
	contactos,
	proveedores,
	tipos_insumo,
	unidades_medida
} from '#lib/server/db/schema/index.ts';

function normalizarCodigoCatalogo(valor: string, prefijo: string) {
	const base = valor
		.trim()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-zA-Z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.toLowerCase();
	return (base || `${prefijo}_${Date.now().toString(36)}`).slice(0, 50);
}

async function crearTipoInsumoSiFalta(ejecutor: Ejecutor, nombre: string) {
	const valor = nombre?.trim();
	if (!valor) return undefined;
	const codigo = normalizarCodigoCatalogo(valor, 'tipo');
	const [existente] = await ejecutor
		.select()
		.from(tipos_insumo)
		.where(or(eq(tipos_insumo.codigo, codigo), ilike(tipos_insumo.nombre, valor)))
		.limit(1);
	if (existente) return existente;
	const [tipo] = await ejecutor
		.insert(tipos_insumo)
		.values({ codigo, nombre: valor, activo: true })
		.returning();
	return tipo;
}

async function crearUnidadMedidaSiFalta(ejecutor: Ejecutor, nombre: string) {
	const valor = nombre?.trim();
	if (!valor) return undefined;
	const codigo = normalizarCodigoCatalogo(valor, 'unidad');
	const [existente] = await ejecutor
		.select()
		.from(unidades_medida)
		.where(or(eq(unidades_medida.codigo, codigo), ilike(unidades_medida.nombre, valor)))
		.limit(1);
	if (existente) return existente;
	const [unidad] = await ejecutor
		.insert(unidades_medida)
		.values({ codigo, nombre: valor, dimension: 'general', activo: true })
		.returning();
	return unidad;
}

async function crearCategoriaInsumoSiFalta(ejecutor: Ejecutor, nombre: string) {
	const valor = nombre?.trim();
	if (!valor) return undefined;
	const [existente] = await ejecutor
		.select()
		.from(categorias_insumos)
		.where(ilike(categorias_insumos.nombre, valor))
		.limit(1);
	if (existente) return existente;
	const [categoria] = await ejecutor
		.insert(categorias_insumos)
		.values({
			nombre: valor,
			descripcion: 'Creada automáticamente durante importación',
			activo: true
		})
		.returning();
	return categoria;
}

async function crearProveedorSiFalta(ejecutor: Ejecutor, nombre: string) {
	const valor = nombre?.trim();
	if (!valor) return undefined;
	const codigo = normalizarCodigoCatalogo(valor, 'prov');
	const [empresaExistente] = await ejecutor
		.select()
		.from(contactos)
		.where(ilike(contactos.razon_social, valor))
		.limit(1);

	const contacto_id =
		empresaExistente?.id ??
		(
			await ejecutor
				.insert(contactos)
				.values({ razon_social: valor, pais: 'Argentina', activo: true, es_cliente: false })
				.returning()
		).at(0)?.id;

	if (!contacto_id) return undefined;

	const [proveedorExistente] = await ejecutor
		.select()
		.from(proveedores)
		.where(or(eq(proveedores.codigo, codigo), eq(proveedores.contacto_id, contacto_id)))
		.limit(1);
	if (proveedorExistente) return proveedorExistente;
	const [proveedor] = await ejecutor
		.insert(proveedores)
		.values({ contacto_id, codigo, activo: true })
		.returning();
	return proveedor;
}

export async function resolverCatalogos(ejecutor: Ejecutor, tipo: string, unidad: string) {
	const tipoId = Number(tipo);
	const unidadId = Number(unidad);
	const [tipoCatalogo, unidadCatalogo] = await secuencial(
		() =>
			ejecutor
				.select({ id: tipos_insumo.id, codigo: tipos_insumo.codigo, nombre: tipos_insumo.nombre })
				.from(tipos_insumo)
				.where(
					tipoId > 0
						? eq(tipos_insumo.id, tipoId)
						: or(eq(tipos_insumo.codigo, tipo), ilike(tipos_insumo.nombre, tipo))
				)
				.limit(1),
		() =>
			ejecutor
				.select({
					id: unidades_medida.id,
					codigo: unidades_medida.codigo,
					nombre: unidades_medida.nombre
				})
				.from(unidades_medida)
				.where(
					unidadId > 0
						? eq(unidades_medida.id, unidadId)
						: or(eq(unidades_medida.codigo, unidad), ilike(unidades_medida.nombre, unidad))
				)
				.limit(1)
	);

	const tipoResolvido = tipoCatalogo[0] ?? (await crearTipoInsumoSiFalta(ejecutor, tipo));
	const unidadResolvida = unidadCatalogo[0] ?? (await crearUnidadMedidaSiFalta(ejecutor, unidad));

	return { tipo_id: tipoResolvido?.id, unidad_id: unidadResolvida?.id };
}

const idElegido = (valor: string) => {
	const id = Number(valor);
	if (!valor.trim() || Number.isNaN(id)) return null;
	if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
		error(400, 'Tipo o unidad inválidos');
	}
	return id;
};

export async function resolverCatalogosElegidos(tx: Tx, tipo: string, unidad: string) {
	await exigirExistentes(tx, tipos_insumo, idElegido(tipo), 'Tipo no encontrado');
	await exigirExistentes(tx, unidades_medida, idElegido(unidad), 'Unidad no encontrada');
	return resolverCatalogos(tx, tipo, unidad);
}

export async function resolverImportacion(
	ejecutor: Ejecutor,
	fila: {
		tipo: string;
		unidad: string;
		categoria?: string;
		proveedor?: string;
	}
) {
	const catalogo = await resolverCatalogos(ejecutor, fila.tipo, fila.unidad);
	const [categoria, proveedor] = await Promise.all([
		fila.categoria
			? ejecutor
					.select({ id: categorias_insumos.id })
					.from(categorias_insumos)
					.where(
						or(
							ilike(categorias_insumos.nombre, fila.categoria),
							eq(categorias_insumos.id, Number(fila.categoria) || -1)
						)
					)
					.limit(1)
			: [],
		fila.proveedor
			? ejecutor
					.select({ id: proveedores.id })
					.from(proveedores)
					.innerJoin(contactos, eq(proveedores.contacto_id, contactos.id))
					.where(
						or(
							eq(proveedores.codigo, fila.proveedor),
							ilike(contactos.razon_social, fila.proveedor),
							eq(proveedores.id, Number(fila.proveedor) || -1)
						)
					)
					.limit(1)
			: []
	]);

	const categoriaFinal =
		categoria[0] ??
		(fila.categoria ? await crearCategoriaInsumoSiFalta(ejecutor, fila.categoria) : undefined);
	const proveedorFinal =
		proveedor[0] ??
		(fila.proveedor ? await crearProveedorSiFalta(ejecutor, fila.proveedor) : undefined);

	return {
		...catalogo,
		categoria_id: categoriaFinal?.id,
		proveedor_id: proveedorFinal?.id
	};
}

export const tiposInsumo = (ejecutor: Ejecutor) =>
	ejecutor
		.select({ id: tipos_insumo.id, nombre: tipos_insumo.nombre })
		.from(tipos_insumo)
		.orderBy(tipos_insumo.nombre);

export const unidadesInsumo = (ejecutor: Ejecutor) =>
	ejecutor
		.select({ id: unidades_medida.id, nombre: unidades_medida.nombre })
		.from(unidades_medida)
		.orderBy(unidades_medida.nombre);

export const categoriasInsumo = (ejecutor: Ejecutor) =>
	ejecutor
		.select({ id: categorias_insumos.id, nombre: categorias_insumos.nombre })
		.from(categorias_insumos)
		.where(eq(categorias_insumos.activo, true))
		.orderBy(categorias_insumos.nombre);

export const proveedoresActivos = (ejecutor: Ejecutor) =>
	ejecutor
		.select({ id: proveedores.id, nombre: contactos.razon_social })
		.from(proveedores)
		.innerJoin(contactos, eq(proveedores.contacto_id, contactos.id))
		.where(eq(proveedores.activo, true))
		.orderBy(contactos.razon_social);
