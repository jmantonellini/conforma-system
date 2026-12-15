import { getPedidos, getEstadosPedido } from '#lib/modulos/pedidos/pedidos.remote.ts';
import { leerFiltrosPedidos } from '#lib/modulos/pedidos/filtros.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const [pedidosData, estados] = await Promise.all([
		getPedidos(leerFiltrosPedidos(url.searchParams)),
		getEstadosPedido()
	]);

	return {
		pedidos: pedidosData.data,
		total: pedidosData.total,
		totales: pedidosData.totales,
		totalPages: pedidosData.totalPages,
		currentPage: pedidosData.currentPage,
		estados
	};
};
