import type { ReadonlyURLSearchParams } from '$app/state';
import { idsUrl, listaUrl, opcionUrl, ordenUrl, paginaUrl } from '#lib/utils/filtros-url.ts';
import { ESTADOS_EMPLEADO, ORDEN_EMPLEADOS } from './tipos';

export const valorZona = (zona: string) => zona.replaceAll(',', '');

export const leerFiltrosEmpleados = (params: ReadonlyURLSearchParams) => ({
	search: params.get('search') || undefined,
	estado: opcionUrl(params, 'estado', ESTADOS_EMPLEADO),
	sedes: idsUrl(params, 'sede'),
	departamentos: idsUrl(params, 'departamento'),
	puestos: idsUrl(params, 'puesto'),
	zonas: listaUrl(params, 'zona'),
	ingreso: params.get('ingreso') || undefined,
	...ordenUrl(params, ORDEN_EMPLEADOS),
	page: paginaUrl(params)
});

export type FiltrosEmpleados = ReturnType<typeof leerFiltrosEmpleados>;
