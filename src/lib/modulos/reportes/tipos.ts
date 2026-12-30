import { moduloHabilitado } from '#lib/modulos/configuracion/modulos.ts';
import type { Agrupacion, Rango } from './periodos';

export const SECCIONES_REPORTE = [
	{ valor: 'ventas', etiqueta: 'Ventas', modulo: 'pedidos' },
	{ valor: 'rentabilidad', etiqueta: 'Rentabilidad', modulo: 'pedidos', importes: true },
	{ valor: 'cotizaciones', etiqueta: 'Cotizaciones', modulo: 'cotizaciones' },
	{ valor: 'produccion', etiqueta: 'Producción', modulo: 'fabricacion' },
	{ valor: 'insumos', etiqueta: 'Consumo de insumos', modulo: 'insumos' },
	{ valor: 'entregas', etiqueta: 'Consumo por lugar', modulo: 'entregas' },
	{ valor: 'personal', etiqueta: 'Altas y bajas', modulo: 'personal', reservada: true }
] as const;

export const seccionesHabilitadas = (
	modulos: readonly string[] | null | undefined,
	{ importes, personal }: { importes: boolean; personal: boolean }
) =>
	SECCIONES_REPORTE.filter(
		(seccion) =>
			moduloHabilitado(modulos, seccion.modulo) &&
			(importes || !('importes' in seccion)) &&
			(personal || !('reservada' in seccion))
	);

export type SeccionReporte = (typeof SECCIONES_REPORTE)[number]['valor'];
export type Formato = 'moneda' | 'numero' | 'porcentaje' | 'dias' | 'texto';
export type Valor = string | number | null;

export type Indicador = {
	etiqueta: string;
	valor: number | null;
	previo: number | null;
	formato: Formato;
	mejorSiSube?: boolean;
	ayuda?: string;
	grupo?: 'hoy';
	detalle?: string;
};

export type Serie = {
	titulo: string;
	formato: Formato;
	puntos: { clave: string; etiqueta: string; valor: number }[];
};

export type Tabla = {
	titulo: string;
	columnas: { clave: string; etiqueta: string; formato?: Formato }[];
	filas: Record<string, Valor>[];
	vacio?: string;
};

export type Reporte = {
	seccion: SeccionReporte;
	rango: Rango;
	previo: Rango;
	agrupacion: Agrupacion;
	indicadores: Indicador[];
	series: Serie[];
	tablas: Tabla[];
};
