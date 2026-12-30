import { and, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { mesDe, hoyLocal, type Rango } from '#lib/modulos/reportes/periodos.ts';
import { enRango } from '#lib/modulos/reportes/rango.server.ts';
import { db } from '#lib/server/db/index.ts';
import {
	insumo_presentaciones,
	insumos,
	lugares,
	orden_entrega_lineas,
	ordenes_entrega
} from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { lugarAccesible, type AccesoEntregas } from './acceso.server';
import { ESTADOS_ENTREGA_ABIERTOS } from './tipos';
import type { Tope } from './tope';

const abierta = inArray(ordenes_entrega.estado, [...ESTADOS_ENTREGA_ABIERTOS]);
const costoLinea = sql`coalesce(${orden_entrega_lineas.cantidad_entregada}, ${orden_entrega_lineas.cantidad_preparada}, ${orden_entrega_lineas.cantidad}) * ${orden_entrega_lineas.factor} * coalesce(${orden_entrega_lineas.costo_unitario}, ${insumos.costo_unitario})`;
const sumaSi = (condicion: typeof abierta) =>
	sql<number>`coalesce(sum(${costoLinea}) filter (where ${condicion}), 0)`.mapWith(Number);

export async function topesDeLugares(
	ids: number[],
	{ mes = mesDe(hoyLocal()), excluir }: { mes?: Rango; excluir?: number } = {},
	ejecutor: Ejecutor = db
) {
	if (!ids.length) return new Map<number, Tope>();
	const conTope = await ejecutor
		.select({ id: lugares.id, tope: lugares.tope_mensual })
		.from(lugares)
		.where(and(inArray(lugares.id, ids), isNotNull(lugares.tope_mensual)));
	if (!conTope.length) return new Map<number, Tope>();
	const esMesActual = mes.desde === mesDe(hoyLocal()).desde;
	const entregada = and(
		eq(ordenes_entrega.estado, 'entregada'),
		enRango(ordenes_entrega.entregada_at, mes)
	)!;
	const consumos = await ejecutor
		.select({
			lugar_id: ordenes_entrega.lugar_id,
			entregado: sumaSi(entregada),
			en_curso: sumaSi(abierta)
		})
		.from(ordenes_entrega)
		.innerJoin(orden_entrega_lineas, eq(orden_entrega_lineas.orden_entrega_id, ordenes_entrega.id))
		.innerJoin(insumos, eq(insumos.id, orden_entrega_lineas.insumo_id))
		.where(
			and(
				inArray(
					ordenes_entrega.lugar_id,
					conTope.map((lugar) => lugar.id)
				),
				esMesActual ? or(entregada, abierta) : entregada,
				excluir ? ne(ordenes_entrega.id, excluir) : undefined
			)
		)
		.groupBy(ordenes_entrega.lugar_id);
	return new Map(
		conTope.map(({ id, tope }): [number, Tope] => {
			const consumo = consumos.find((fila) => fila.lugar_id === id);
			return [
				id,
				{ tope: tope!, entregado: consumo?.entregado ?? 0, en_curso: consumo?.en_curso ?? 0 }
			];
		})
	);
}

type LineaPedida = { insumo_id: number; presentacion_id?: number | null; cantidad: number };

async function costoPedido(ejecutor: Ejecutor, lineas: LineaPedida[]) {
	if (!lineas.length) return 0;
	const costos = await ejecutor
		.select({ id: insumos.id, costo: insumos.costo_unitario })
		.from(insumos)
		.where(
			inArray(
				insumos.id,
				lineas.map((linea) => linea.insumo_id)
			)
		);
	const presentacionIds = lineas.flatMap((linea) => linea.presentacion_id ?? []);
	const presentaciones = presentacionIds.length
		? await ejecutor
				.select({ id: insumo_presentaciones.id, factor: insumo_presentaciones.factor })
				.from(insumo_presentaciones)
				.where(inArray(insumo_presentaciones.id, presentacionIds))
		: [];
	return lineas.reduce((total, linea) => {
		const costo = costos.find((insumo) => insumo.id === linea.insumo_id)?.costo ?? 0;
		const factor = presentaciones.find((p) => p.id === linea.presentacion_id)?.factor ?? 1;
		return total + linea.cantidad * factor * costo;
	}, 0);
}

export async function topeConPedido(
	{ lugar_id, orden_id, lineas }: { lugar_id: number; orden_id?: number; lineas: LineaPedida[] },
	acceso: AccesoEntregas,
	ejecutor: Ejecutor = db
): Promise<Tope | null> {
	const [lugar] = await ejecutor
		.select({ id: lugares.id })
		.from(lugares)
		.where(and(eq(lugares.id, lugar_id), lugarAccesible(lugares.id, acceso)));
	if (!lugar) return null;
	const tope = (await topesDeLugares([lugar_id], { excluir: orden_id }, ejecutor)).get(lugar_id);
	if (!tope) return null;
	return { ...tope, en_curso: tope.en_curso + (await costoPedido(ejecutor, lineas)) };
}
