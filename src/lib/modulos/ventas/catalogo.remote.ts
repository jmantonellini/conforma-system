import * as v from 'valibot';
import { query } from '$app/server';
import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { listarInsumos } from '#lib/modulos/insumos/insumos.server.ts';
import {
	getProductoConRecetaService,
	getProductosListado,
	obtenerPrecioProducto,
	recetaSinImportes
} from '#lib/modulos/productos/productos.server.ts';
import { LIMITE_INSUMOS_VENTA } from '#lib/modulos/ventas/tipos.ts';
import { error } from '@sveltejs/kit';

const Documento = v.picklist(['cotizaciones', 'pedidos']);
type Documento = v.InferOutput<typeof Documento>;

async function importesDe(documento: Documento) {
	const usuario = await requirePermission(documento, 'view');
	return puedeVerImportes(usuario, documento);
}

const Busqueda = v.object({
	documento: Documento,
	search: v.optional(v.string()),
	limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 100)
});

const BusquedaInsumos = v.object({
	...Busqueda.entries,
	limit: v.optional(
		v.pipe(v.number(), v.minValue(1), v.maxValue(LIMITE_INSUMOS_VENTA)),
		LIMITE_INSUMOS_VENTA
	)
});

const ProductoDeDocumento = v.object({ documento: Documento, productoId: v.number() });

export const getProductosVenta = query(Busqueda, async ({ documento, search, limit }) =>
	getProductosListado({ search, limit, incluirPrecios: await importesDe(documento) })
);

export const getInsumosVenta = query(BusquedaInsumos, async ({ documento, search, limit }) =>
	listarInsumos({ search, limit }, await importesDe(documento))
);

export const getProductoRecetaVenta = query(
	ProductoDeDocumento,
	async ({ documento, productoId }) => {
		const resultado = await getProductoConRecetaService(productoId);
		return (await importesDe(documento)) ? resultado : recetaSinImportes(resultado);
	}
);

export const getProductoPrecioVenta = query(
	ProductoDeDocumento,
	async ({ documento, productoId }) => {
		if (!(await importesDe(documento))) error(403, 'No tenés permiso para ver importes');
		return obtenerPrecioProducto(productoId);
	}
);
