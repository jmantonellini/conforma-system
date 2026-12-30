import type { ReadonlyURLSearchParams } from '$app/state';
import * as v from 'valibot';
import { idsUrl } from '#lib/utils/filtros-url.ts';
import { PERIODOS } from './periodos';
import { SECCIONES_REPORTE } from './tipos';

const ids = v.optional(v.array(v.pipe(v.number(), v.integer(), v.minValue(1))));

export const ConsultaReporteSchema = v.object({
	seccion: v.optional(v.picklist(SECCIONES_REPORTE.map((s) => s.valor)), 'ventas'),
	periodo: v.optional(v.picklist(PERIODOS.map((p) => p.valor)), 'mes'),
	desde: v.optional(v.string()),
	hasta: v.optional(v.string()),
	clientes: ids,
	lugares: ids,
	insumos: ids
});

export type ConsultaReporte = v.InferOutput<typeof ConsultaReporteSchema>;

export function consultaDesdeUrl(params: ReadonlyURLSearchParams) {
	const resultado = v.safeParse(ConsultaReporteSchema, {
		seccion: params.get('seccion') ?? undefined,
		periodo: params.get('periodo') ?? undefined,
		desde: params.get('desde') ?? undefined,
		hasta: params.get('hasta') ?? undefined,
		clientes: idsUrl(params, 'cliente'),
		lugares: idsUrl(params, 'lugar'),
		insumos: idsUrl(params, 'insumo')
	});
	return resultado.success ? resultado.output : v.parse(ConsultaReporteSchema, {});
}
