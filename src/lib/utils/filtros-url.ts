export const listaUrl = (params: URLSearchParams, clave: string) =>
	(params.get(clave) ?? '').split(',').filter(Boolean);

export const idsUrl = (params: URLSearchParams, clave: string) =>
	listaUrl(params, clave)
		.map(Number)
		.filter((id) => Number.isInteger(id) && id > 0);

export const opcionesUrl = <T extends string>(
	params: URLSearchParams,
	clave: string,
	valores: readonly T[]
) => listaUrl(params, clave).filter((valor): valor is T => valores.includes(valor as T));

export const opcionUrl = <T extends string>(
	params: URLSearchParams,
	clave: string,
	valores: readonly T[]
) => {
	const valor = params.get(clave);
	return valores.includes(valor as T) ? (valor as T) : undefined;
};

export const ordenUrl = <T extends string>(params: URLSearchParams, valores: readonly T[]) => ({
	sort: opcionUrl(params, 'sort', valores),
	direction: params.get('direction') === 'desc' ? ('desc' as const) : ('asc' as const)
});

export const paginaUrl = (params: URLSearchParams) =>
	Math.max(1, Number.parseInt(params.get('page') ?? '1') || 1);
