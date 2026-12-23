import {
	getCategorias,
	getMarcas,
	getProductoById,
	getProductoConReceta,
	getTiposUso,
	getTiposVehiculo
} from '#lib/modulos/productos/productos.remote.ts';
import { getInsumosOpciones } from '#lib/modulos/insumos/insumos.remote.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const producto = await getProductoById(String(params.id));
	const [recetaData, insumos, categorias, marcas, tiposDeUso, tiposVehiculo] = await Promise.all([
		getProductoConReceta(producto.id),
		getInsumosOpciones(),
		getCategorias(),
		getMarcas(),
		getTiposUso(),
		getTiposVehiculo()
	]);
	return {
		producto,
		receta: recetaData.recetaDirecta,
		insumos,
		categorias,
		marcas,
		tiposDeUso,
		tiposVehiculo
	};
};
