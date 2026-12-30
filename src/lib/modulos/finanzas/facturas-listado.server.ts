import { and, desc, eq, inArray, ne, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { facturas, pedidos } from '#lib/server/db/schema/index.ts';
import { condicionPeriodo, ordenSegun } from '#lib/server/listados.ts';
import { formatearCuit } from '#lib/utils/cuit.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { formatearFactura, type ClaseFactura, type OrdenFacturas } from './tipos';

const signo = sql`case when ${facturas.tipo} in ('NCA', 'NCB') then -1 else 1 end`;

const COLUMNAS_ORDEN: Record<OrdenFacturas, (AnyColumn | SQL)[]> = {
	comprobante: [facturas.tipo, facturas.punto_venta, facturas.numero],
	fecha: [facturas.fecha],
	cliente: [sql`lower(${facturas.receptor_razon_social})`],
	total: [sql`${facturas.total} * ${signo}`]
};

export type FiltrosFacturas = {
	busqueda: string;
	clase: ClaseFactura;
	fecha?: string;
	contacto_id?: number;
	puntos?: number[];
	sort?: OrdenFacturas;
	direction?: 'asc' | 'desc';
	pagina: number;
	limite?: number;
};

export async function listarFacturas(filtros: FiltrosFacturas) {
	const limite = filtros.limite ?? 50;
	const numero = Number(filtros.busqueda.replace(/\D/g, ''));
	const tipos = {
		factura: ['FA', 'FB'],
		credito: ['NCA', 'NCB'],
		debito: ['NDA', 'NDB']
	} as const;
	const condicion = and(
		filtros.contacto_id ? eq(facturas.contacto_id, filtros.contacto_id) : undefined,
		filtros.puntos?.length ? inArray(facturas.punto_venta, filtros.puntos) : undefined,
		condicionPeriodo(facturas.fecha, filtros.fecha),
		filtros.clase === 'sin_cae'
			? ne(facturas.estado, 'autorizada')
			: filtros.clase !== 'todas'
				? inArray(facturas.tipo, [...tipos[filtros.clase]])
				: undefined,
		filtros.busqueda
			? sql`(${facturas.receptor_razon_social} ilike ${`%${filtros.busqueda}%`} or ${facturas.receptor_documento} ilike ${`%${filtros.busqueda.replace(/\D/g, '') || filtros.busqueda}%`}${numero ? sql` or ${facturas.numero} = ${numero}` : sql``})`
			: undefined
	);
	const autorizada = sql`${facturas.estado} = 'autorizada'`;
	const [filas, [resumen]] = await Promise.all([
		db
			.select({
				id: facturas.id,
				tipo: facturas.tipo,
				punto_venta: facturas.punto_venta,
				numero: facturas.numero,
				fecha: facturas.fecha,
				cliente: facturas.receptor_razon_social,
				contacto_id: facturas.contacto_id,
				documento: facturas.receptor_documento,
				neto: facturas.neto_gravado,
				iva: facturas.iva,
				total: facturas.total,
				estado: facturas.estado,
				simulada: facturas.simulada,
				pedido_id: facturas.pedido_id,
				pedido: pedidos.numero_pedido
			})
			.from(facturas)
			.leftJoin(pedidos, eq(pedidos.id, facturas.pedido_id))
			.where(condicion)
			.orderBy(
				...(ordenSegun(COLUMNAS_ORDEN, filtros.sort, filtros.direction ?? 'asc') ?? []),
				desc(facturas.fecha),
				desc(facturas.id)
			)
			.limit(limite)
			.offset((filtros.pagina - 1) * limite),
		db
			.select({
				cantidad: sql<number>`count(*)`.mapWith(Number),
				netoFirmado:
					sql<number>`coalesce(sum((${facturas.neto_gravado} + ${facturas.no_gravado} + ${facturas.exento}) * ${signo}) filter (where ${autorizada}), 0)`.mapWith(
						Number
					),
				iva: sql<number>`coalesce(sum(${facturas.iva} * ${signo}) filter (where ${autorizada}), 0)`.mapWith(
					Number
				),
				total:
					sql<number>`coalesce(sum(${facturas.total} * ${signo}) filter (where ${autorizada}), 0)`.mapWith(
						Number
					),
				sinCae: sql<number>`count(*) filter (where not ${autorizada})`.mapWith(Number)
			})
			.from(facturas)
			.where(condicion)
	]);
	return {
		data: filas.map((fila) => ({
			...fila,
			codigo: formatearFactura(fila.tipo, fila.punto_venta, fila.numero),
			documento: fila.documento.length === 11 ? formatearCuit(fila.documento) : fila.documento
		})),
		total: resumen.cantidad,
		resumen: {
			neto: redondearPrecio(resumen.netoFirmado),
			iva: redondearPrecio(resumen.iva),
			total: redondearPrecio(resumen.total),
			sinCae: resumen.sinCae
		},
		paginas: Math.max(1, Math.ceil(resumen.cantidad / limite)),
		pagina: filtros.pagina
	};
}
