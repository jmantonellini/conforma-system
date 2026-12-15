import type { PageLoad } from './$types';
import { TIPOS_PIEZA } from '#lib/modulos/productos/tipos.ts';

export const load: PageLoad = ({ url }) => {
	const sort = url.searchParams.get('sort') === 'codigo' ? 'codigo' : 'nombre';
	return {
		filtros: {
			search: url.searchParams.get('search') || undefined,
			categoriaId: Number(url.searchParams.get('categoria')) || undefined,
			tipoPieza: TIPOS_PIEZA.find((tipo) => tipo === url.searchParams.get('tipo')),
			sort,
			direction: url.searchParams.get('direction') === 'desc' ? 'desc' : 'asc',
			page: Number(url.searchParams.get('page')) || 1
		} as const
	};
};
