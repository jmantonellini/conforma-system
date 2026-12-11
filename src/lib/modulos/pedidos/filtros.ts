import { MONEDAS, type Moneda } from '$lib/utils/moneda';
import { TIPOS_TRABAJO, type TipoTrabajo } from '$lib/modulos/ventas/trabajo';
import {
	FILTRO_COBRO_PEDIDOS,
	FILTRO_ENTREGA_PEDIDOS,
	ORDEN_PEDIDOS,
	type FiltroCobroPedidos,
	type FiltroEntregaPedidos,
	type OrdenPedidos
} from './tipos';

const lista = (params: URLSearchParams, clave: string) =>
	(params.get(clave) ?? '').split(',').filter(Boolean);

const entre = <T extends string>(valores: readonly T[], valor: string | null) =>
	valores.includes(valor as T) ? (valor as T) : undefined;

export function leerFiltrosPedidos(params: URLSearchParams) {
	return {
		search: params.get('search') || undefined,
		estados: lista(params, 'estado')
			.map(Number)
			.filter((id) => Number.isInteger(id) && id > 0),
		tipos: lista(params, 'tipo').filter((tipo): tipo is TipoTrabajo =>
			TIPOS_TRABAJO.includes(tipo as TipoTrabajo)
		),
		monedas: lista(params, 'moneda').filter((moneda): moneda is Moneda =>
			MONEDAS.includes(moneda as Moneda)
		),
		fecha: params.get('fecha') || undefined,
		entrega: entre<FiltroEntregaPedidos>(
			FILTRO_ENTREGA_PEDIDOS.map((filtro) => filtro.valor),
			params.get('entrega')
		),
		cobro: entre<FiltroCobroPedidos>(
			FILTRO_COBRO_PEDIDOS.map((filtro) => filtro.valor),
			params.get('cobro')
		),
		sort: entre<OrdenPedidos>(ORDEN_PEDIDOS, params.get('sort')),
		direction: params.get('direction') === 'desc' ? ('desc' as const) : ('asc' as const),
		page: Math.max(1, Number.parseInt(params.get('page') ?? '1') || 1)
	};
}
