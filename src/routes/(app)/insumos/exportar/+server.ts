import { error } from '@sveltejs/kit';
import { asc, eq, sql } from 'drizzle-orm';
import * as XLSX from 'xlsx';
import { requireImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { db } from '#lib/server/db/index.ts';
import {
	categorias_insumos,
	contactos,
	insumo_proveedores,
	insumos,
	proveedores,
	unidadInsumo,
	tipoInsumo
} from '#lib/server/db/schema/index.ts';
import { esProveedorHabitual } from '#lib/modulos/insumos/proveedores.server.ts';

export async function GET() {
	try {
		await requirePermission('insumos', 'view');
		await requireImportes('insumos');
	} catch (cause) {
		if (
			cause instanceof Error &&
			['No autorizado', 'No tenés permiso para realizar esta acción'].includes(cause.message)
		) {
			throw error(403, 'No tenés permiso para exportar insumos');
		}
		throw cause;
	}

	const filas = await db
		.select({
			codigo: insumos.codigo,
			nombre: insumos.nombre,
			marca: insumos.marca,
			variante: insumos.variante,
			tipo: tipoInsumo,
			tipo_id: insumos.tipo_id,
			unidad: unidadInsumo,
			unidad_id: insumos.unidad_id,
			costo_unitario:
				sql<number>`round(${insumos.costo_unitario} / (1 + ${insumos.flete_porcentaje} / 100), 6)`.mapWith(
					Number
				),
			flete_porcentaje: insumos.flete_porcentaje,
			costo_final: insumos.costo_unitario,
			categoria: categorias_insumos.nombre,
			categoria_id: insumos.categoria_id,
			proveedor: sql<string | null>`coalesce(${proveedores.codigo}, ${contactos.razon_social})`,
			proveedor_nombre: contactos.razon_social,
			activo: insumos.activo,
			observaciones: insumos.observaciones,
			created_at: insumos.created_at,
			updated_at: insumos.updated_at
		})
		.from(insumos)
		.leftJoin(categorias_insumos, eq(insumos.categoria_id, categorias_insumos.id))
		.leftJoin(insumo_proveedores, esProveedorHabitual)
		.leftJoin(proveedores, eq(insumo_proveedores.proveedor_id, proveedores.id))
		.leftJoin(contactos, eq(proveedores.contacto_id, contactos.id))
		.orderBy(asc(insumos.codigo));

	const hoja = XLSX.utils.json_to_sheet(filas);
	const libro = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(libro, hoja, 'Insumos');
	const archivo = XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });

	return new Response(archivo, {
		headers: {
			'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			'Content-Disposition': 'attachment; filename="insumos.xlsx"',
			'Cache-Control': 'no-store'
		}
	});
}
