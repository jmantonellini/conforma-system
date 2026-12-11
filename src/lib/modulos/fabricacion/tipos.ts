export const FABRICACION_GRUPO = {
	PREPARACION: 'preparacion',
	ACTIVO: 'activo',
	PAUSADO: 'pausado',
	FINAL: 'final'
} as const;

export const ESTADO_INICIAL_FABRICACION = 'preparando_material';

export const ESTADO_FABRICACION = Object.freeze({
	PAUSADO: 'pausado',
	EN_PRODUCCION: 'en_produccion',
	LIMPIEZA: 'limpieza',
	TERMINADO: 'terminado'
} as const);

export const PRIORIDAD_FABRICACION = Object.freeze({
	NORMAL: 0,
	URGENTE: 1,
	CRITICA: 2
} as const);

export const ETIQUETA_PRIORIDAD: Record<number, { nombre: string; color: string }> = {
	[PRIORIDAD_FABRICACION.NORMAL]: { nombre: 'Normal', color: 'neutral' },
	[PRIORIDAD_FABRICACION.URGENTE]: { nombre: 'Urgente', color: 'warning' },
	[PRIORIDAD_FABRICACION.CRITICA]: { nombre: 'Crítica', color: 'error' }
};

export function rangosNumeros(numeros: (number | null)[]) {
	const ordenados = numeros.filter((n): n is number => n !== null).sort((a, b) => a - b);
	const rangos: string[] = [];
	for (let i = 0; i < ordenados.length; i++) {
		const inicio = ordenados[i];
		while (ordenados[i + 1] === ordenados[i] + 1) i++;
		const fin = ordenados[i];
		rangos.push(
			fin === inicio
				? String(inicio)
				: fin === inicio + 1
					? `${inicio}, ${fin}`
					: `${inicio} al ${fin}`
		);
	}
	return rangos.join(', ');
}

export const etiquetaUnidad = (unidad: { numero: number | null; numero_serie: string }) =>
	unidad.numero ? `N° ${unidad.numero}` : unidad.numero_serie;

export const ORDEN_FABRICACION = [
	'orden',
	'trabajo',
	'estado',
	'prioridad',
	'responsable',
	'inicio',
	'entrega'
] as const;
export type OrdenFabricacion = (typeof ORDEN_FABRICACION)[number];

export const FILTRO_ENTREGA_ORDENES = [
	{ valor: 'atrasadas', etiqueta: 'Atrasadas' },
	{ valor: 'proximas', etiqueta: 'Próximos 7 días' },
	{ valor: 'sin_fecha', etiqueta: 'Sin fecha' },
	{ valor: 'terminadas', etiqueta: 'Terminadas' }
] as const;
export const ENTREGAS_ORDEN = FILTRO_ENTREGA_ORDENES.map((filtro) => filtro.valor);
export type EntregaOrden = (typeof FILTRO_ENTREGA_ORDENES)[number]['valor'];

export const FILTRO_DESTINO_ORDENES = [
	{ valor: 'pedido', etiqueta: 'Para pedidos' },
	{ valor: 'stock', etiqueta: 'Para stock' }
] as const;
export const DESTINOS_ORDEN = FILTRO_DESTINO_ORDENES.map((filtro) => filtro.valor);
export type DestinoOrden = (typeof FILTRO_DESTINO_ORDENES)[number]['valor'];

export const SIN_RESPONSABLE = 'ninguno';
