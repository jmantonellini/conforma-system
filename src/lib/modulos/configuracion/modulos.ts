export const MODULOS_CONTRATABLES = [
	{ modulo: 'cotizaciones', requiere: [] },
	{ modulo: 'pedidos', requiere: [] },
	{ modulo: 'fabricacion', requiere: ['pedidos', 'productos'] },
	{ modulo: 'envios', requiere: ['pedidos'] },
	{ modulo: 'productos', requiere: [] },
	{ modulo: 'autopartes', requiere: ['productos'] },
	{ modulo: 'insumos', requiere: [] },
	{ modulo: 'compras', requiere: [] },
	{ modulo: 'stock', requiere: ['productos'] },
	{ modulo: 'reportes', requiere: [] },
	{ modulo: 'finanzas', requiere: [] },
	{ modulo: 'entregas', requiere: ['insumos'] }
] as const satisfies readonly { modulo: string; requiere: readonly string[] }[];

export const ETIQUETAS_MODULO: Record<string, string> = {
	autopartes: 'Autopartes (vehículos y tipos de pieza)'
};

export type ModuloContratable = (typeof MODULOS_CONTRATABLES)[number]['modulo'];

export const TODOS_LOS_MODULOS: ModuloContratable[] = MODULOS_CONTRATABLES.map(
	({ modulo }) => modulo
);

const contratables = new Set<string>(TODOS_LOS_MODULOS);

export const esContratable = (modulo: string): modulo is ModuloContratable =>
	contratables.has(modulo);

export function modulosActivos(contratados: readonly string[]) {
	const activos = new Set(contratados.filter(esContratable));
	let cambio = true;
	while (cambio) {
		cambio = false;
		for (const { modulo, requiere } of MODULOS_CONTRATABLES) {
			if (activos.has(modulo) && requiere.some((otro) => !activos.has(otro))) {
				activos.delete(modulo);
				cambio = true;
			}
		}
	}
	return activos;
}

export function moduloHabilitado(
	contratados: readonly string[] | null | undefined,
	modulo: string
) {
	if (!contratados || !esContratable(modulo)) return true;
	return modulosActivos(contratados).has(modulo);
}

const SIN_DIVISION_POR_SEDE = new Set([
	'cotizaciones',
	'pedidos',
	'fabricacion',
	'envios',
	'stock',
	'finanzas',
	'configuracion'
]);

export const reservadoATodasLasSedes = (
	{ limite_sede }: { limite_sede?: number | null },
	modulo: string
) => limite_sede !== null && limite_sede !== undefined && SIN_DIVISION_POR_SEDE.has(modulo);

export const permisoReal = (modulo: string) => (modulo === 'facturas' ? 'finanzas' : modulo);
