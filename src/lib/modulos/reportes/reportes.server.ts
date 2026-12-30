import {
	and,
	count,
	countDistinct,
	desc,
	eq,
	inArray,
	isNotNull,
	ne,
	not,
	or,
	sql,
	sum,
	type SQL
} from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { aliasedTable } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { diaPrometido } from '#lib/modulos/pedidos/fecha-prometida.server.ts';
import {
	contactos,
	cotizaciones,
	empleados,
	estados,
	insumos,
	lineas_pedido,
	logs_cambios_estado,
	movimientos_insumos,
	ordenes_fabricacion,
	pagos,
	pedidos,
	pedido_insumos,
	productos,
	recibos,
	nombreInsumo,
	unidadInsumo,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { CANALES_COTIZACION } from '#lib/modulos/cotizaciones/canales.ts';
import {
	ZONA_HORARIA,
	agrupacionPara,
	describirMes,
	hoyLocal,
	inicioDeGrupo,
	mesDe,
	rangoDe,
	etiquetaGrupo,
	grupos,
	rangoPrevio,
	type Agrupacion,
	type Periodo,
	type Rango
} from './periodos';
import { puedeVerImportes, requirePermission, tienePermiso } from '#lib/server/auth/permissions.ts';
import type { ConsultaReporte } from './consulta';
import { enRango, grupoDe } from './rango.server';
import {
	consumoDetallado,
	consumoPorFecha,
	consumoPorLugar,
	lugaresConTope,
	type FiltrosConsumo
} from '#lib/modulos/entregas/consumo.server.ts';
import { usoTope } from '#lib/modulos/entregas/tope.ts';
import { topesDeLugares } from '#lib/modulos/entregas/tope.server.ts';
import { filasPersonal } from '#lib/modulos/personal/movimientos.server.ts';
import {
	movimientosPersonal,
	porDepartamento,
	porMotivo,
	type FilaPersonal
} from '#lib/modulos/personal/movimientos.ts';
import { textoFecha } from '#lib/utils/fechas.ts';
import {
	seccionesHabilitadas,
	type Indicador,
	type Reporte,
	type SeccionReporte,
	type Serie,
	type Tabla
} from './tipos';
import { error } from '@sveltejs/kit';

type Contexto = {
	rango: Rango;
	previo: Rango;
	agrupacion: Agrupacion;
	importes: boolean;
	filtros: FiltrosConsumo;
};

const numero = (valor: unknown) => Number(valor ?? 0);
const division = (a: number, b: number) => (b ? a / b : null);

function serie(
	titulo: string,
	formato: Serie['formato'],
	{ rango, agrupacion }: Contexto,
	filas: { grupo: string; valor: unknown }[]
): Serie {
	const porGrupo = new Map(filas.map((fila) => [fila.grupo, numero(fila.valor)]));
	return {
		titulo,
		formato,
		puntos: grupos(rango, agrupacion).map((clave) => ({
			clave,
			etiqueta: etiquetaGrupo(clave, agrupacion),
			valor: porGrupo.get(clave) ?? 0
		}))
	};
}

const comparar = async <T>(contexto: Contexto, calcular: (rango: Rango) => Promise<T>) => {
	const [actual, previo] = await Promise.all([calcular(contexto.rango), calcular(contexto.previo)]);
	return { actual, previo };
};

const estadoPedido = aliasedTable(estados, 'estado_pedido');
const usdPedido = (columna: PgColumn | SQL) =>
	sql<number>`${columna} / (CASE WHEN ${pedidos.moneda} = 'ARS' THEN ${pedidos.tipo_cambio} ELSE 1 END)`;
const usdCotizacion = (columna: PgColumn) =>
	sql<number>`${columna} / (CASE WHEN ${cotizaciones.moneda} = 'ARS' THEN ${cotizaciones.tipo_cambio} ELSE 1 END)`;
const pedidoVigente = (rango: Rango) =>
	and(enRango(pedidos.fecha_pedido, rango), ne(estadoPedido.slug, 'cancelado'));

const contar = (condicion: SQL) =>
	sql<number>`count(*) filter (where ${condicion})`.mapWith(Number);
const entregado = (rango: Rango) =>
	and(eq(estadoPedido.slug, 'entregado'), enRango(pedidos.fecha_entrega_real, rango));
const saldoPedido = usdPedido(
	sql`${pedidos.precio_total} - coalesce(${pedidos.anticipo}, 0) - coalesce((
		select sum(${pagos.monto_aplicado}) from ${pagos} where ${pagos.pedido_id} = ${pedidos.id}
	), 0)`
);
const sumaUsd = (expresion: SQL) => sql<number>`coalesce(sum(${expresion}), 0)`.mapWith(Number);
const atrasado = sql`${diaPrometido} < (now() AT TIME ZONE ${ZONA_HORARIA})::date`;
const enCartera = and(eq(estadoPedido.es_final, false), eq(pedidos.historico, false));

function sumarSeries(...listas: { grupo: string; valor: unknown }[][]) {
	const total = new Map<string, number>();
	for (const fila of listas.flat()) {
		total.set(fila.grupo, (total.get(fila.grupo) ?? 0) + numero(fila.valor));
	}
	return [...total].map(([grupo, valor]) => ({ grupo, valor }));
}

const plural = (cantidad: number, singular: string, varios: string) =>
	`${cantidad} ${cantidad === 1 ? singular : varios}`;

const esCobro = sql`not exists (
	select 1 from ${recibos} where ${recibos.id} = ${pagos.recibo_id} and ${recibos.ajuste}
)`;

async function ventas(contexto: Contexto): Promise<Omit<Reporte, keyof Contexto | 'seccion'>> {
	const { importes, rango, agrupacion } = contexto;
	const totales = async (periodo: Rango) => {
		const [[tomados], [entregados], [anticipos], [cobros]] = await Promise.all([
			db
				.select({ pedidos: count(), monto: sumaUsd(usdPedido(pedidos.precio_total)) })
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.where(pedidoVigente(periodo)),
			db
				.select({ pedidos: count(), monto: sumaUsd(usdPedido(pedidos.precio_total)) })
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.where(entregado(periodo)),
			db
				.select({ monto: sumaUsd(usdPedido(pedidos.anticipo)) })
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.where(pedidoVigente(periodo)),
			db
				.select({ monto: sumaUsd(usdPedido(pagos.monto_aplicado)) })
				.from(pagos)
				.innerJoin(pedidos, eq(pedidos.id, pagos.pedido_id))
				.where(and(enRango(pagos.fecha_pago, periodo), esCobro))
		]);
		return {
			tomados: tomados.pedidos,
			tomado: tomados.monto,
			entregados: entregados.pedidos,
			entregado: entregados.monto,
			cobrado: anticipos.monto + cobros.monto,
			ticket: division(tomados.monto, tomados.pedidos)
		};
	};

	const [{ actual, previo }, serieTomado, serieEntregado, serieAnticipos, seriePagos] =
		await Promise.all([
			comparar(contexto, totales),
			db
				.select({
					grupo: grupoDe(pedidos.fecha_pedido, agrupacion),
					valor: importes ? sumaUsd(usdPedido(pedidos.precio_total)) : count()
				})
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.where(pedidoVigente(rango))
				.groupBy(sql`1`),
			db
				.select({
					grupo: grupoDe(pedidos.fecha_entrega_real, agrupacion),
					valor: importes ? sumaUsd(usdPedido(pedidos.precio_total)) : count()
				})
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.where(entregado(rango))
				.groupBy(sql`1`),
			db
				.select({
					grupo: grupoDe(pedidos.fecha_pedido, agrupacion),
					valor: sumaUsd(usdPedido(pedidos.anticipo))
				})
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.where(pedidoVigente(rango))
				.groupBy(sql`1`),
			db
				.select({
					grupo: grupoDe(pagos.fecha_pago, agrupacion),
					valor: sumaUsd(usdPedido(pagos.monto_aplicado))
				})
				.from(pagos)
				.innerJoin(pedidos, eq(pedidos.id, pagos.pedido_id))
				.where(and(enRango(pagos.fecha_pago, rango), esCobro))
				.groupBy(sql`1`)
		]);

	const [[cartera], [porCobrar], carteraPorEstado, deudores, clientes, articulos] =
		await Promise.all([
			db
				.select({
					pedidos: count(),
					monto: sumaUsd(usdPedido(pedidos.precio_total)),
					listos: contar(eq(estadoPedido.slug, 'completado')),
					montoListos: sumaUsd(
						sql`case when ${estadoPedido.slug} = 'completado' then ${usdPedido(pedidos.precio_total)} end`
					),
					atrasados: contar(atrasado)
				})
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.where(enCartera),
			db
				.select({ pedidos: count(), saldo: sumaUsd(saldoPedido) })
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.where(
					and(
						eq(estadoPedido.slug, 'entregado'),
						eq(pedidos.historico, false),
						sql`${saldoPedido} > 0.5`
					)
				),
			db
				.select({
					estado: estadoPedido.nombre,
					pedidos: count(),
					monto: sumaUsd(usdPedido(pedidos.precio_total)),
					atrasados: contar(atrasado)
				})
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.where(enCartera)
				.groupBy(estadoPedido.nombre, estadoPedido.orden)
				.orderBy(estadoPedido.orden),
			importes
				? db
						.select({
							pedido: sql<string>`${pedidos.numero_pedido} || coalesce(' · ' || ${contactos.razon_social}, '')`,
							dias: sql<number>`extract(epoch from now() - ${pedidos.fecha_entrega_real}) / 86400`.mapWith(
								Number
							),
							total: usdPedido(pedidos.precio_total).mapWith(Number),
							saldo: saldoPedido.mapWith(Number)
						})
						.from(pedidos)
						.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
						.leftJoin(contactos, eq(contactos.id, pedidos.contacto_id))
						.where(
							and(
								eq(estadoPedido.slug, 'entregado'),
								eq(pedidos.historico, false),
								sql`${saldoPedido} > 0.5`
							)
						)
						.orderBy(desc(saldoPedido))
						.limit(15)
				: Promise.resolve([]),
			db
				.select({
					cliente: contactos.razon_social,
					pedidos: count(),
					monto: sumaUsd(usdPedido(pedidos.precio_total))
				})
				.from(pedidos)
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.innerJoin(contactos, eq(contactos.id, pedidos.contacto_id))
				.where(pedidoVigente(rango))
				.groupBy(contactos.razon_social)
				.orderBy(desc(importes ? sumaUsd(usdPedido(pedidos.precio_total)) : count()))
				.limit(10),
			db
				.select({
					articulo: sql<string>`coalesce(${productos.nombre}, ${lineas_pedido.descripcion_personalizada}, 'Trabajo personalizado')`,
					unidades: sum(lineas_pedido.cantidad),
					monto: sumaUsd(usdPedido(lineas_pedido.subtotal))
				})
				.from(lineas_pedido)
				.innerJoin(pedidos, eq(pedidos.id, lineas_pedido.pedido_id))
				.innerJoin(estadoPedido, eq(estadoPedido.id, pedidos.estado_id))
				.leftJoin(productos, eq(productos.id, lineas_pedido.producto_id))
				.where(pedidoVigente(rango))
				.groupBy(sql`1`)
				.orderBy(desc(sum(lineas_pedido.cantidad)))
				.limit(10)
		]);

	const enPedidos = (cantidad: number) => plural(cantidad, 'pedido', 'pedidos');
	const indicadoresPeriodo: Indicador[] = importes
		? [
				{
					etiqueta: 'Pedidos tomados',
					valor: actual.tomado,
					previo: previo.tomado,
					formato: 'moneda',
					mejorSiSube: true,
					detalle: enPedidos(actual.tomados),
					ayuda: 'Pedidos aceptados en el período, por fecha del pedido. Mide cuánto trabajo entró.'
				},
				{
					etiqueta: 'Entregado',
					valor: actual.entregado,
					previo: previo.entregado,
					formato: 'moneda',
					mejorSiSube: true,
					detalle: enPedidos(actual.entregados),
					ayuda:
						'Pedidos que pasaron a Entregado en el período, sin importar cuándo se tomaron. Es lo que se vendió en términos contables.'
				},
				{
					etiqueta: 'Cobrado',
					valor: actual.cobrado,
					previo: previo.cobrado,
					formato: 'moneda',
					mejorSiSube: true,
					ayuda:
						'Pagos recibidos en el período, de cualquier pedido, más los anticipos de los pedidos tomados en el período.'
				},
				{
					etiqueta: 'Ticket promedio',
					valor: actual.ticket,
					previo: previo.ticket,
					formato: 'moneda',
					mejorSiSube: true,
					ayuda: 'Monto promedio de los pedidos tomados en el período.'
				}
			]
		: [
				{
					etiqueta: 'Pedidos tomados',
					valor: actual.tomados,
					previo: previo.tomados,
					formato: 'numero',
					mejorSiSube: true,
					ayuda: 'Pedidos aceptados en el período, por fecha del pedido.'
				},
				{
					etiqueta: 'Pedidos entregados',
					valor: actual.entregados,
					previo: previo.entregados,
					formato: 'numero',
					mejorSiSube: true,
					ayuda: 'Pedidos que pasaron a Entregado en el período.'
				}
			];
	const atrasados: Indicador = {
		etiqueta: 'Entregas atrasadas',
		valor: cartera.atrasados,
		previo: null,
		formato: 'numero',
		grupo: 'hoy',
		ayuda: 'Pedidos sin entregar cuya fecha de entrega prometida ya pasó.'
	};
	const indicadoresHoy: Indicador[] = importes
		? [
				{
					etiqueta: 'Por entregar',
					valor: cartera.monto,
					previo: null,
					formato: 'moneda',
					grupo: 'hoy',
					detalle: enPedidos(cartera.pedidos),
					ayuda: 'Cartera: pedidos aceptados que todavía no se entregaron, de cualquier fecha.'
				},
				{
					etiqueta: 'Listo para entregar',
					valor: cartera.montoListos,
					previo: null,
					formato: 'moneda',
					grupo: 'hoy',
					detalle: enPedidos(cartera.listos),
					ayuda: 'Pedidos completados que esperan ser entregados o retirados.'
				},
				{
					etiqueta: 'Por cobrar',
					valor: porCobrar.saldo,
					previo: null,
					formato: 'moneda',
					grupo: 'hoy',
					detalle: enPedidos(porCobrar.pedidos),
					ayuda: 'Saldo pendiente de los pedidos ya entregados.'
				},
				atrasados
			]
		: [
				{
					etiqueta: 'Por entregar',
					valor: cartera.pedidos,
					previo: null,
					formato: 'numero',
					grupo: 'hoy',
					ayuda: 'Pedidos aceptados que todavía no se entregaron, de cualquier fecha.'
				},
				{
					etiqueta: 'Listos para entregar',
					valor: cartera.listos,
					previo: null,
					formato: 'numero',
					grupo: 'hoy',
					ayuda: 'Pedidos completados que esperan ser entregados o retirados.'
				},
				atrasados
			];

	const formato = importes ? 'moneda' : 'numero';
	const montoSi = importes
		? [{ clave: 'monto', etiqueta: 'Monto', formato: 'moneda' as const }]
		: [];
	return {
		indicadores: [...indicadoresPeriodo, ...indicadoresHoy],
		series: [
			serie('Pedidos tomados', formato, contexto, serieTomado),
			serie(importes ? 'Entregado' : 'Pedidos entregados', formato, contexto, serieEntregado),
			...(importes
				? [serie('Cobrado', 'moneda', contexto, sumarSeries(serieAnticipos, seriePagos))]
				: [])
		],
		tablas: [
			{
				titulo: 'Principales clientes',
				columnas: [
					{ clave: 'cliente', etiqueta: 'Cliente', formato: 'texto' },
					{ clave: 'pedidos', etiqueta: 'Pedidos', formato: 'numero' },
					...montoSi
				],
				filas: clientes
			},
			{
				titulo: 'Artículos más vendidos',
				columnas: [
					{ clave: 'articulo', etiqueta: 'Artículo', formato: 'texto' },
					{ clave: 'unidades', etiqueta: 'Unidades', formato: 'numero' },
					...montoSi
				],
				filas: articulos.map((a) => ({ ...a, unidades: numero(a.unidades) }))
			},
			{
				titulo: 'Cartera por estado · hoy',
				columnas: [
					{ clave: 'estado', etiqueta: 'Estado', formato: 'texto' },
					{ clave: 'pedidos', etiqueta: 'Pedidos', formato: 'numero' },
					{ clave: 'atrasados', etiqueta: 'Atrasados', formato: 'numero' },
					...montoSi
				],
				filas: carteraPorEstado,
				vacio: 'No hay pedidos por entregar'
			},
			...(importes
				? [
						{
							titulo: 'Entregados con saldo · hoy',
							columnas: [
								{ clave: 'pedido', etiqueta: 'Pedido', formato: 'texto' as const },
								{ clave: 'dias', etiqueta: 'Entregado hace', formato: 'dias' as const },
								{ clave: 'total', etiqueta: 'Total', formato: 'moneda' as const },
								{ clave: 'saldo', etiqueta: 'Saldo', formato: 'moneda' as const }
							],
							filas: deudores,
							vacio: 'No hay saldos pendientes'
						}
					]
				: [])
		]
	};
}

const usdPedidoAlias = (columna: string) =>
	sql.raw(`coalesce(${columna}, 0) / (case when p.moneda = 'ARS' then p.tipo_cambio else 1 end)`);

type FilaRentabilidad = {
	pedido: string;
	cliente: string;
	grupo: string;
	venta: number;
	venta_con_costo: number;
	costo: number;
	lineas: number;
	sin_costo: number;
};

async function renglonesPorPedido(rango: Rango, agrupacion: Agrupacion) {
	const { rows } = await db.execute<Record<keyof FilaRentabilidad | 'total', string>>(sql`
		with renglones as (
			select l.pedido_id, l.cantidad::numeric cantidad, l.precio_unitario precio, l.costo_materiales costo
			from ${lineas_pedido} l
			union all
			select i.pedido_id, i.cantidad, i.precio_unitario, i.costo_unitario from ${pedido_insumos} i
		)
		select p.numero_pedido pedido, c.razon_social cliente,
			to_char(date_trunc(${agrupacion}, p.fecha_pedido at time zone ${ZONA_HORARIA}), 'YYYY-MM-DD') grupo,
			sum(r.cantidad * ${usdPedidoAlias('r.precio')}) venta,
			coalesce(sum(r.cantidad * ${usdPedidoAlias('r.precio')}) filter (where r.costo > 0), 0) venta_con_costo,
			sum(r.cantidad * ${usdPedidoAlias('r.costo')}) costo,
			${usdPedidoAlias('p.precio_total')} total,
			count(*) filter (where r.precio > 0) lineas,
			count(*) filter (where r.precio > 0 and coalesce(r.costo, 0) = 0) sin_costo
		from ${pedidos} p
		join ${estados} e on e.id = p.estado_id
		join ${contactos} c on c.id = p.contacto_id
		join renglones r on r.pedido_id = p.id
		where not p.historico and e.slug <> 'cancelado'
			and (p.fecha_pedido at time zone ${ZONA_HORARIA})::date between ${rango.desde}::date and ${rango.hasta}::date
		group by p.id, c.razon_social
		order by p.fecha_pedido desc, p.id desc`);
	return rows.map((fila): FilaRentabilidad => {
		const renglones = numero(fila.venta);
		const venta = Math.min(renglones, numero(fila.total));
		const costo = numero(fila.costo);
		const conCosto = renglones > 0 ? (numero(fila.venta_con_costo) * venta) / renglones : 0;
		const costoAparte = !conCosto && costo > 0;
		return {
			pedido: fila.pedido,
			cliente: fila.cliente,
			grupo: fila.grupo,
			venta,
			venta_con_costo: costoAparte ? venta : conCosto,
			costo,
			lineas: numero(fila.lineas),
			sin_costo: costoAparte ? 0 : numero(fila.sin_costo)
		};
	});
}

function resumirRentabilidad(filas: FilaRentabilidad[]) {
	const suma = (clave: 'venta' | 'venta_con_costo' | 'costo' | 'lineas' | 'sin_costo') =>
		filas.reduce((total, fila) => total + fila[clave], 0);
	const costo = suma('costo');
	const conCosto = suma('venta_con_costo');
	return {
		pedidos: filas.length,
		venta: suma('venta'),
		costo,
		ganancia: conCosto > 0 ? conCosto - costo : null,
		margen: conCosto > 0 ? (conCosto - costo) / conCosto : null,
		lineas: suma('lineas'),
		sin_costo: suma('sin_costo')
	};
}

async function rentabilidad(
	contexto: Contexto
): Promise<Omit<Reporte, keyof Contexto | 'seccion'>> {
	const { actual: filas, previo: filasPrevias } = await comparar(contexto, (rango) =>
		renglonesPorPedido(rango, contexto.agrupacion)
	);
	const actual = resumirRentabilidad(filas);
	const previo = resumirRentabilidad(filasPrevias);
	const agrupar = (clave: 'cliente' | 'grupo') => [
		...Map.groupBy(filas, (fila) => fila[clave]).entries()
	];
	const columnas = [
		{ clave: 'venta', etiqueta: 'Venta', formato: 'moneda' as const },
		{ clave: 'costo', etiqueta: 'Costo', formato: 'moneda' as const },
		{ clave: 'ganancia', etiqueta: 'Ganancia', formato: 'moneda' as const },
		{ clave: 'margen', etiqueta: 'Margen', formato: 'porcentaje' as const },
		{ clave: 'sin_costo', etiqueta: 'Renglones sin costo', formato: 'numero' as const }
	];
	const meses = agrupar('grupo').map(([grupo, lista]) => ({
		grupo,
		valor: resumirRentabilidad(lista).ganancia
	}));
	return {
		indicadores: [
			{
				etiqueta: 'Venta neta',
				valor: actual.venta,
				previo: previo.venta,
				formato: 'moneda',
				mejorSiSube: true,
				detalle: plural(actual.pedidos, 'pedido', 'pedidos'),
				ayuda:
					'Suma de los renglones de los pedidos tomados en el período, sin IVA. Si el total del pedido es menor, por un descuento, cuenta el total.'
			},
			{
				etiqueta: 'Ganancia',
				valor: actual.ganancia,
				previo: previo.ganancia,
				formato: 'moneda',
				mejorSiSube: true,
				ayuda:
					'Venta menos costo, contando solo los renglones que tienen el costo cargado. No descuenta gastos generales.'
			},
			{
				etiqueta: 'Margen',
				valor: actual.margen,
				previo: previo.margen,
				formato: 'porcentaje',
				mejorSiSube: true,
				ayuda: 'Ganancia sobre el precio de venta de los renglones con costo.'
			},
			{
				etiqueta: 'Renglones sin costo',
				valor: actual.sin_costo,
				previo: previo.sin_costo,
				formato: 'numero',
				mejorSiSube: false,
				detalle: `de ${plural(actual.lineas, 'renglón', 'renglones')}`,
				ayuda:
					'Quedan afuera de la ganancia. Cuantos menos haya, más confiable es el margen de este reporte.'
			}
		],
		series: [serie('Ganancia', 'moneda', contexto, meses)],
		tablas: [
			{
				titulo: 'Por cliente',
				columnas: [{ clave: 'cliente', etiqueta: 'Cliente', formato: 'texto' }, ...columnas],
				filas: agrupar('cliente')
					.map(([cliente, lista]) => ({ cliente, ...resumirRentabilidad(lista) }))
					.sort((a, b) => b.venta - a.venta)
			},
			{
				titulo: 'Por pedido',
				columnas: [
					{ clave: 'pedido', etiqueta: 'Pedido', formato: 'texto' },
					{ clave: 'cliente', etiqueta: 'Cliente', formato: 'texto' },
					...columnas
				],
				filas: filas.map((fila) => ({
					pedido: fila.pedido,
					cliente: fila.cliente,
					...resumirRentabilidad([fila])
				}))
			}
		]
	};
}

const estadoCotizacion = aliasedTable(estados, 'estado_cotizacion');
const aprobada = sql`(${estadoCotizacion.slug} = 'aprobada' OR ${cotizaciones.pedido_id} IS NOT NULL)`;
const rechazada = sql`${estadoCotizacion.slug} = 'rechazada'`;

async function cotizacionesReporte(
	contexto: Contexto
): Promise<Omit<Reporte, keyof Contexto | 'seccion'>> {
	const { importes } = contexto;
	const totales = async (rango: Rango) => {
		const [fila] = await db
			.select({
				recibidas: count(),
				enviadas: contar(sql`${cotizaciones.fecha_envio} IS NOT NULL`),
				aprobadas: contar(aprobada),
				rechazadas: contar(rechazada),
				monto: sum(usdCotizacion(cotizaciones.precio_total)),
				dias: sql<number>`avg(extract(epoch from ${cotizaciones.fecha_envio} - ${cotizaciones.created_at}) / 86400)`.mapWith(
					Number
				)
			})
			.from(cotizaciones)
			.innerJoin(estadoCotizacion, eq(estadoCotizacion.id, cotizaciones.estado_id))
			.where(enRango(cotizaciones.created_at, rango));
		return {
			...fila,
			monto: numero(fila.monto),
			aprobacion: division(fila.aprobadas, fila.aprobadas + fila.rechazadas)
		};
	};
	const { actual, previo } = await comparar(contexto, totales);

	const [porGrupo, canales, responsables] = await Promise.all([
		db
			.select({ grupo: grupoDe(cotizaciones.created_at, contexto.agrupacion), valor: count() })
			.from(cotizaciones)
			.where(enRango(cotizaciones.created_at, contexto.rango))
			.groupBy(sql`1`),
		db
			.select({ canal: cotizaciones.canal, recibidas: count(), aprobadas: contar(aprobada) })
			.from(cotizaciones)
			.innerJoin(estadoCotizacion, eq(estadoCotizacion.id, cotizaciones.estado_id))
			.where(enRango(cotizaciones.created_at, contexto.rango))
			.groupBy(cotizaciones.canal)
			.orderBy(desc(count())),
		db
			.select({
				responsable: sql<string>`coalesce(${empleados.nombre} || ' ' || ${empleados.apellido}, 'Sin asignar')`,
				recibidas: count(),
				aprobadas: contar(aprobada)
			})
			.from(cotizaciones)
			.innerJoin(estadoCotizacion, eq(estadoCotizacion.id, cotizaciones.estado_id))
			.leftJoin(empleados, eq(empleados.id, cotizaciones.asignada_a))
			.where(enRango(cotizaciones.created_at, contexto.rango))
			.groupBy(sql`1`)
			.orderBy(desc(count()))
	]);

	const conTasa = <T extends { recibidas: number; aprobadas: number }>(fila: T) => ({
		...fila,
		tasa: division(fila.aprobadas, fila.recibidas)
	});
	return {
		indicadores: [
			{
				etiqueta: 'Recibidas',
				valor: actual.recibidas,
				previo: previo.recibidas,
				formato: 'numero',
				mejorSiSube: true
			},
			{
				etiqueta: 'Enviadas al cliente',
				valor: actual.enviadas,
				previo: previo.enviadas,
				formato: 'numero',
				mejorSiSube: true
			},
			{
				etiqueta: 'Tasa de aprobación',
				valor: actual.aprobacion,
				previo: previo.aprobacion,
				formato: 'porcentaje',
				mejorSiSube: true,
				ayuda: 'Aprobadas sobre las ya decididas (aprobadas + rechazadas).'
			},
			importes
				? {
						etiqueta: 'Monto cotizado',
						valor: actual.monto,
						previo: previo.monto,
						formato: 'moneda',
						mejorSiSube: true
					}
				: {
						etiqueta: 'Días hasta el envío',
						valor: actual.dias,
						previo: previo.dias,
						formato: 'dias',
						mejorSiSube: false
					}
		],
		series: [serie('Cotizaciones recibidas', 'numero', contexto, porGrupo)],
		tablas: [
			{
				titulo: 'Por canal',
				columnas: [
					{ clave: 'canal', etiqueta: 'Canal', formato: 'texto' },
					{ clave: 'recibidas', etiqueta: 'Recibidas', formato: 'numero' },
					{ clave: 'aprobadas', etiqueta: 'Aprobadas', formato: 'numero' },
					{ clave: 'tasa', etiqueta: 'Conversión', formato: 'porcentaje' }
				],
				filas: canales.map((c) =>
					conTasa({
						...c,
						canal: CANALES_COTIZACION[c.canal as keyof typeof CANALES_COTIZACION] ?? c.canal
					})
				)
			},
			{
				titulo: 'Por responsable',
				columnas: [
					{ clave: 'responsable', etiqueta: 'Responsable', formato: 'texto' },
					{ clave: 'recibidas', etiqueta: 'Recibidas', formato: 'numero' },
					{ clave: 'aprobadas', etiqueta: 'Aprobadas', formato: 'numero' },
					{ clave: 'tasa', etiqueta: 'Conversión', formato: 'porcentaje' }
				],
				filas: responsables.map(conTasa)
			}
		]
	};
}

const estadoFinal = aliasedTable(estados, 'estado_final');
const terminadas = (rango: Rango) =>
	and(
		eq(logs_cambios_estado.entidad_tipo, 'unidad'),
		eq(estadoFinal.es_final, true),
		enRango(logs_cambios_estado.created_at, rango)
	);

async function produccion(contexto: Contexto): Promise<Omit<Reporte, keyof Contexto | 'seccion'>> {
	const totales = async (rango: Rango) => {
		const [unidades] = await db
			.select({
				terminadas: countDistinct(logs_cambios_estado.entidad_id),
				defectuosas:
					sql<number>`count(distinct ${logs_cambios_estado.entidad_id}) filter (where ${unidades_fabricacion.es_defectuoso})`.mapWith(
						Number
					)
			})
			.from(logs_cambios_estado)
			.innerJoin(estadoFinal, eq(estadoFinal.id, logs_cambios_estado.estado_nuevo_id))
			.innerJoin(unidades_fabricacion, eq(unidades_fabricacion.id, logs_cambios_estado.entidad_id))
			.where(terminadas(rango));
		const [ordenes] = await db
			.select({ creadas: count() })
			.from(ordenes_fabricacion)
			.where(enRango(ordenes_fabricacion.created_at, rango));
		return { ...unidades, creadas: ordenes.creadas };
	};
	const { actual, previo } = await comparar(contexto, totales);

	const productoId = sql`coalesce(${lineas_pedido.producto_id}, ${ordenes_fabricacion.producto_id})`;
	const [porGrupo, responsables, fabricados, [enCurso]] = await Promise.all([
		db
			.select({
				grupo: grupoDe(logs_cambios_estado.created_at, contexto.agrupacion),
				valor: countDistinct(logs_cambios_estado.entidad_id)
			})
			.from(logs_cambios_estado)
			.innerJoin(estadoFinal, eq(estadoFinal.id, logs_cambios_estado.estado_nuevo_id))
			.where(terminadas(contexto.rango))
			.groupBy(sql`1`),
		db
			.select({
				responsable: sql<string>`coalesce(${empleados.nombre} || ' ' || ${empleados.apellido}, 'Sin asignar')`,
				unidades: countDistinct(logs_cambios_estado.entidad_id),
				ordenes: countDistinct(ordenes_fabricacion.id)
			})
			.from(logs_cambios_estado)
			.innerJoin(estadoFinal, eq(estadoFinal.id, logs_cambios_estado.estado_nuevo_id))
			.innerJoin(unidades_fabricacion, eq(unidades_fabricacion.id, logs_cambios_estado.entidad_id))
			.innerJoin(
				ordenes_fabricacion,
				eq(ordenes_fabricacion.id, unidades_fabricacion.orden_fabricacion_id)
			)
			.leftJoin(empleados, eq(empleados.id, ordenes_fabricacion.asignado_a))
			.where(terminadas(contexto.rango))
			.groupBy(sql`1`)
			.orderBy(desc(countDistinct(logs_cambios_estado.entidad_id))),
		db
			.select({
				producto: sql<string>`coalesce(${productos.nombre}, ${ordenes_fabricacion.nombre_trabajo})`,
				unidades: countDistinct(logs_cambios_estado.entidad_id)
			})
			.from(logs_cambios_estado)
			.innerJoin(estadoFinal, eq(estadoFinal.id, logs_cambios_estado.estado_nuevo_id))
			.innerJoin(unidades_fabricacion, eq(unidades_fabricacion.id, logs_cambios_estado.entidad_id))
			.innerJoin(
				ordenes_fabricacion,
				eq(ordenes_fabricacion.id, unidades_fabricacion.orden_fabricacion_id)
			)
			.leftJoin(
				lineas_pedido,
				sql`${lineas_pedido.id} = coalesce(${unidades_fabricacion.linea_pedido_id}, ${ordenes_fabricacion.linea_pedido_id})`
			)
			.leftJoin(productos, sql`${productos.id} = ${productoId}`)
			.where(terminadas(contexto.rango))
			.groupBy(sql`1`)
			.orderBy(desc(countDistinct(logs_cambios_estado.entidad_id)))
			.limit(10),
		db
			.select({ unidades: count() })
			.from(unidades_fabricacion)
			.innerJoin(estados, eq(estados.id, unidades_fabricacion.estado_id))
			.where(eq(estados.es_final, false))
	]);

	return {
		indicadores: [
			{
				etiqueta: 'Unidades terminadas',
				valor: actual.terminadas,
				previo: previo.terminadas,
				formato: 'numero',
				mejorSiSube: true
			},
			{
				etiqueta: 'Órdenes creadas',
				valor: actual.creadas,
				previo: previo.creadas,
				formato: 'numero',
				mejorSiSube: true
			},
			{
				etiqueta: 'Defectuosas',
				valor: actual.defectuosas,
				previo: previo.defectuosas,
				formato: 'numero',
				mejorSiSube: false
			},
			{
				etiqueta: 'En curso hoy',
				valor: enCurso.unidades,
				previo: null,
				formato: 'numero',
				ayuda: 'Unidades que todavía no llegaron a un estado final.'
			}
		],
		series: [serie('Unidades terminadas', 'numero', contexto, porGrupo)],
		tablas: [
			{
				titulo: 'Por responsable',
				columnas: [
					{ clave: 'responsable', etiqueta: 'Responsable', formato: 'texto' },
					{ clave: 'ordenes', etiqueta: 'Órdenes', formato: 'numero' },
					{ clave: 'unidades', etiqueta: 'Unidades', formato: 'numero' }
				],
				filas: responsables
			},
			{
				titulo: 'Productos fabricados',
				columnas: [
					{ clave: 'producto', etiqueta: 'Producto', formato: 'texto' },
					{ clave: 'unidades', etiqueta: 'Unidades', formato: 'numero' }
				],
				filas: fabricados
			}
		]
	};
}

const valorMovimiento =
	sql<number>`coalesce(sum(${movimientos_insumos.cantidad} * ${insumos.costo_unitario}), 0)`.mapWith(
		Number
	);
const devuelto = and(
	eq(movimientos_insumos.tipo, 'ajuste_entrada'),
	isNotNull(movimientos_insumos.orden_entrega_id)
)!;
const cantidadConsumida = sql`case when ${devuelto} then -${movimientos_insumos.cantidad} else ${movimientos_insumos.cantidad} end`;
const sumaConsumida = sql<number>`coalesce(sum(${cantidadConsumida}), 0)`.mapWith(Number);
const valorConsumido =
	sql<number>`coalesce(sum((${cantidadConsumida}) * ${insumos.costo_unitario}), 0)`.mapWith(Number);
const salidas = contar(ne(movimientos_insumos.tipo, 'ajuste_entrada'));
const consumos = (rango: Rango) =>
	and(
		or(inArray(movimientos_insumos.tipo, ['consumo', 'ajuste_salida']), devuelto),
		enRango(movimientos_insumos.created_at, rango)
	);

async function insumosReporte(
	contexto: Contexto
): Promise<Omit<Reporte, keyof Contexto | 'seccion'>> {
	const { importes } = contexto;
	const totales = async (rango: Rango) => {
		const [consumo] = await db
			.select({
				valor: valorConsumido,
				insumos: countDistinct(movimientos_insumos.insumo_id),
				movimientos: salidas
			})
			.from(movimientos_insumos)
			.innerJoin(insumos, eq(insumos.id, movimientos_insumos.insumo_id))
			.where(consumos(rango));
		const [ingresos] = await db
			.select({ valor: valorMovimiento })
			.from(movimientos_insumos)
			.innerJoin(insumos, eq(insumos.id, movimientos_insumos.insumo_id))
			.where(
				and(
					inArray(movimientos_insumos.tipo, ['ingreso', 'ajuste_entrada']),
					not(devuelto),
					enRango(movimientos_insumos.created_at, rango)
				)
			);
		return {
			consumo: consumo.valor,
			insumos: consumo.insumos,
			movimientos: consumo.movimientos,
			ingresos: ingresos.valor
		};
	};
	const { actual, previo } = await comparar(contexto, totales);

	const [porGrupo, principales, porOrden] = await Promise.all([
		db
			.select({
				grupo: grupoDe(movimientos_insumos.created_at, contexto.agrupacion),
				valor: importes ? valorConsumido : salidas
			})
			.from(movimientos_insumos)
			.innerJoin(insumos, eq(insumos.id, movimientos_insumos.insumo_id))
			.where(consumos(contexto.rango))
			.groupBy(sql`1`),
		db
			.select({
				codigo: insumos.codigo,
				insumo: nombreInsumo,
				unidad: unidadInsumo,
				cantidad: sumaConsumida,
				valor: valorConsumido
			})
			.from(movimientos_insumos)
			.innerJoin(insumos, eq(insumos.id, movimientos_insumos.insumo_id))
			.where(consumos(contexto.rango))
			.groupBy(insumos.id)
			.orderBy(desc(importes ? valorConsumido : sumaConsumida))
			.limit(15),
		db
			.select({
				orden: sql<string>`'OF-' || ${ordenes_fabricacion.id} || ' · ' || ${ordenes_fabricacion.nombre_trabajo}`,
				insumos: countDistinct(movimientos_insumos.insumo_id),
				valor: valorConsumido
			})
			.from(movimientos_insumos)
			.innerJoin(insumos, eq(insumos.id, movimientos_insumos.insumo_id))
			.innerJoin(
				ordenes_fabricacion,
				eq(ordenes_fabricacion.id, movimientos_insumos.orden_fabricacion_id)
			)
			.where(and(consumos(contexto.rango), isNotNull(movimientos_insumos.orden_fabricacion_id)))
			.groupBy(ordenes_fabricacion.id, ordenes_fabricacion.nombre_trabajo)
			.orderBy(desc(valorConsumido))
			.limit(10)
	]);

	return {
		indicadores: [
			...(importes
				? ([
						{
							etiqueta: 'Consumo valorizado',
							valor: actual.consumo,
							previo: previo.consumo,
							formato: 'moneda',
							mejorSiSube: false,
							ayuda: 'Cantidades consumidas al costo actual de cada insumo.'
						},
						{
							etiqueta: 'Ingresos valorizados',
							valor: actual.ingresos,
							previo: previo.ingresos,
							formato: 'moneda'
						}
					] satisfies Indicador[])
				: []),
			{
				etiqueta: 'Insumos distintos',
				valor: actual.insumos,
				previo: previo.insumos,
				formato: 'numero'
			},
			{
				etiqueta: 'Movimientos de salida',
				valor: actual.movimientos,
				previo: previo.movimientos,
				formato: 'numero'
			}
		],
		series: [
			serie(
				importes ? 'Consumo valorizado' : 'Movimientos de salida',
				importes ? 'moneda' : 'numero',
				contexto,
				porGrupo
			)
		],
		tablas: [
			{
				titulo: 'Insumos más consumidos',
				columnas: [
					{ clave: 'insumo', etiqueta: 'Insumo', formato: 'texto' },
					{ clave: 'cantidad', etiqueta: 'Cantidad', formato: 'numero' },
					{ clave: 'unidad', etiqueta: 'Unidad', formato: 'texto' },
					...(importes ? [{ clave: 'valor', etiqueta: 'Valor', formato: 'moneda' as const }] : [])
				],
				filas: principales
			},
			{
				titulo: 'Consumo por orden de fabricación',
				columnas: [
					{ clave: 'orden', etiqueta: 'Orden', formato: 'texto' },
					{ clave: 'insumos', etiqueta: 'Insumos', formato: 'numero' },
					...(importes ? [{ clave: 'valor', etiqueta: 'Valor', formato: 'moneda' as const }] : [])
				],
				filas: porOrden
			}
		]
	};
}

async function entregasReporte(
	contexto: Contexto
): Promise<Omit<Reporte, keyof Contexto | 'seccion'>> {
	const { importes, filtros, rango, agrupacion } = contexto;
	const mes = mesDe(rango.hasta);
	const [{ actual, previo }, detalle, porFecha, sitios] = await Promise.all([
		comparar(contexto, (periodo) => consumoPorLugar(periodo, filtros)),
		consumoDetallado(rango, filtros),
		consumoPorFecha(rango, agrupacion, filtros),
		lugaresConTope(filtros)
	]);
	const topes = await topesDeLugares(
		sitios.map((sitio) => sitio.id),
		{ mes }
	);
	const enMesActual = mes.desde === mesDe(hoyLocal()).desde;
	const sumar = (filas: { costo: number; entregas: number }[], campo: 'costo' | 'entregas') =>
		filas.reduce((total, fila) => total + fila[campo], 0);
	const masImportante = (
		a: { costo: number; entregas: number },
		b: { costo: number; entregas: number }
	) => (importes ? b.costo - a.costo : b.entregas - a.entregas);
	const costoPrevio = new Map(previo.map((fila) => [fila.lugar_id, fila.costo]));

	const porLugar = actual
		.map((fila) => ({
			lugar: fila.lugar,
			cliente: fila.cliente,
			entregas: fila.entregas,
			costo: fila.costo,
			previo: costoPrevio.get(fila.lugar_id) ?? 0
		}))
		.sort(masImportante);
	const porCliente = [...Map.groupBy(actual, (fila) => fila.cliente_id).values()]
		.map((filas) => ({
			cliente: filas[0].cliente,
			lugares: filas.length,
			entregas: sumar(filas, 'entregas'),
			costo: sumar(filas, 'costo'),
			previo: filas.reduce((total, fila) => total + (costoPrevio.get(fila.lugar_id) ?? 0), 0)
		}))
		.sort(masImportante);
	const porInsumo = [...Map.groupBy(detalle, (fila) => fila.insumo_id).values()]
		.map((filas) => ({
			codigo: filas[0].codigo,
			insumo: filas[0].insumo,
			lugares: filas.length,
			cantidad: filas.reduce((total, fila) => total + fila.cantidad, 0),
			unidad: filas[0].unidad,
			costo: filas.reduce((total, fila) => total + fila.costo, 0)
		}))
		.sort((a, b) => (importes ? b.costo - a.costo : b.lugares - a.lugares));
	const porTope = sitios
		.flatMap((sitio) => {
			const tope = topes.get(sitio.id);
			return tope
				? [{ lugar: sitio.lugar, cliente: sitio.cliente, ...tope, uso: usoTope(tope) }]
				: [];
		})
		.sort((a, b) => b.uso - a.uso);
	const sinCosto = porInsumo.filter((fila) => !fila.costo).length;
	const excedidos = porTope.filter((fila) => fila.uso > 1).length;

	const columnaCosto = importes
		? [{ clave: 'costo', etiqueta: 'Costo', formato: 'moneda' as const }]
		: [];
	const columnasCosto = importes
		? [...columnaCosto, { clave: 'previo', etiqueta: 'Anterior', formato: 'moneda' as const }]
		: [];
	const unSoloInsumo = filtros.insumos?.length === 1 && porInsumo[0];
	return {
		indicadores: [
			...(importes
				? ([
						{
							etiqueta: 'Costo entregado',
							valor: sumar(actual, 'costo'),
							previo: sumar(previo, 'costo'),
							formato: 'moneda',
							mejorSiSube: false,
							ayuda: 'Lo entregado, al costo que tenía cada insumo el día de la entrega.',
							detalle: sinCosto
								? `${plural(sinCosto, 'insumo', 'insumos')} sin costo cargado`
								: undefined
						}
					] satisfies Indicador[])
				: []),
			...(unSoloInsumo
				? ([
						{
							etiqueta: `Cantidad (${unSoloInsumo.unidad})`,
							valor: unSoloInsumo.cantidad,
							previo: null,
							formato: 'numero'
						}
					] satisfies Indicador[])
				: []),
			{
				etiqueta: 'Entregas',
				valor: sumar(actual, 'entregas'),
				previo: sumar(previo, 'entregas'),
				formato: 'numero'
			},
			{
				etiqueta: 'Lugares abastecidos',
				valor: actual.length,
				previo: previo.length,
				formato: 'numero'
			},
			...(porTope.length
				? ([
						{
							etiqueta: 'Lugares pasados del tope',
							valor: excedidos,
							previo: null,
							formato: 'numero',
							detalle: `de ${porTope.length} con tope, en ${describirMes(mes.desde)}`
						}
					] satisfies Indicador[])
				: [])
		],
		series: [
			...(importes
				? [
						serie(
							'Costo entregado',
							'moneda',
							contexto,
							porFecha.map(({ grupo, costo }) => ({ grupo, valor: costo }))
						)
					]
				: []),
			serie(
				'Entregas',
				'numero',
				contexto,
				porFecha.map(({ grupo, entregas }) => ({ grupo, valor: entregas }))
			)
		],
		tablas: [
			...(porTope.length
				? [
						{
							titulo: `Tope de ${describirMes(mes.desde)}`,
							columnas: [
								{ clave: 'lugar', etiqueta: 'Lugar', formato: 'texto' as const },
								{ clave: 'cliente', etiqueta: 'Cliente', formato: 'texto' as const },
								{ clave: 'uso', etiqueta: 'Usado', formato: 'porcentaje' as const },
								...(importes
									? [
											{ clave: 'entregado', etiqueta: 'Entregado', formato: 'moneda' as const },
											...(enMesActual
												? [{ clave: 'en_curso', etiqueta: 'En curso', formato: 'moneda' as const }]
												: []),
											{ clave: 'tope', etiqueta: 'Tope', formato: 'moneda' as const }
										]
									: [])
							],
							filas: porTope
						}
					]
				: []),
			{
				titulo: 'Consumo por cliente',
				columnas: [
					{ clave: 'cliente', etiqueta: 'Cliente', formato: 'texto' },
					{ clave: 'lugares', etiqueta: 'Lugares', formato: 'numero' },
					{ clave: 'entregas', etiqueta: 'Entregas', formato: 'numero' },
					...columnasCosto
				],
				filas: porCliente
			},
			{
				titulo: 'Consumo por lugar',
				columnas: [
					{ clave: 'lugar', etiqueta: 'Lugar', formato: 'texto' },
					{ clave: 'cliente', etiqueta: 'Cliente', formato: 'texto' },
					{ clave: 'entregas', etiqueta: 'Entregas', formato: 'numero' },
					...columnasCosto
				],
				filas: porLugar
			},
			{
				titulo: 'Consumo por insumo',
				columnas: [
					{ clave: 'insumo', etiqueta: 'Insumo', formato: 'texto' },
					{ clave: 'lugares', etiqueta: 'Lugares', formato: 'numero' },
					{ clave: 'cantidad', etiqueta: 'Cantidad', formato: 'numero' },
					{ clave: 'unidad', etiqueta: 'Unidad', formato: 'texto' },
					...columnaCosto
				],
				filas: porInsumo
			},
			{
				titulo: 'Detalle por lugar e insumo',
				columnas: [
					{ clave: 'lugar', etiqueta: 'Lugar', formato: 'texto' },
					{ clave: 'cliente', etiqueta: 'Cliente', formato: 'texto' },
					{ clave: 'insumo', etiqueta: 'Insumo', formato: 'texto' },
					{ clave: 'cantidad', etiqueta: 'Cantidad', formato: 'numero' },
					{ clave: 'unidad', etiqueta: 'Unidad', formato: 'texto' },
					...columnaCosto
				],
				filas: detalle
			}
		]
	};
}

async function personalReporte(
	contexto: Contexto
): Promise<Omit<Reporte, keyof Contexto | 'seccion'>> {
	const { rango, previo: rangoAnterior, agrupacion } = contexto;
	const personal = await filasPersonal();
	const actual = movimientosPersonal(personal, rango);
	const previo = movimientosPersonal(personal, rangoAnterior);
	const contarPor = (fechas: (string | null)[]) =>
		[
			...Map.groupBy(
				fechas.filter((dia) => dia !== null),
				(dia) => inicioDeGrupo(dia, agrupacion)
			)
		].map(([grupo, dias]) => ({ grupo, valor: dias.length }));
	const columna = (clave: keyof FilaPersonal, etiqueta: string) => ({
		clave,
		etiqueta,
		formato: 'texto' as const
	});
	const empleado = columna('empleado', 'Empleado');
	const ingreso = columna('ingreso', 'Ingreso');
	const lugarDeTrabajo = [columna('departamento', 'Departamento'), columna('puesto', 'Puesto')];
	const conFechas = (fila: FilaPersonal) => ({
		...fila,
		ingreso: fila.ingreso && textoFecha(fila.ingreso),
		baja: fila.baja && textoFecha(fila.baja),
		activo: null
	});
	return {
		indicadores: [
			{
				etiqueta: 'Plantel al cierre',
				valor: actual.plantel,
				previo: previo.plantel,
				formato: 'numero',
				ayuda: 'Empleados que estaban trabajando el último día del período.'
			},
			{
				etiqueta: 'Altas',
				valor: actual.altas.length,
				previo: previo.altas.length,
				formato: 'numero'
			},
			{
				etiqueta: 'Bajas',
				valor: actual.bajas.length,
				previo: previo.bajas.length,
				formato: 'numero',
				mejorSiSube: false
			},
			{
				etiqueta: 'Rotación',
				valor: actual.rotacion,
				previo: previo.rotacion,
				formato: 'porcentaje',
				mejorSiSube: false,
				ayuda: 'Bajas del período sobre el plantel promedio.'
			}
		],
		series: [
			serie('Altas', 'numero', contexto, contarPor(actual.altas.map((fila) => fila.ingreso))),
			serie('Bajas', 'numero', contexto, contarPor(actual.bajas.map((fila) => fila.baja)))
		],
		tablas: [
			{
				titulo: 'Altas',
				columnas: [empleado, ingreso, ...lugarDeTrabajo],
				filas: actual.altas.map(conFechas)
			},
			{
				titulo: 'Bajas',
				columnas: [
					empleado,
					columna('baja', 'Baja'),
					columna('motivo', 'Motivo'),
					ingreso,
					...lugarDeTrabajo
				],
				filas: actual.bajas.map(conFechas)
			},
			{
				titulo: 'Plantel por departamento',
				columnas: [
					{ clave: 'departamento', etiqueta: 'Departamento', formato: 'texto' },
					{ clave: 'plantel', etiqueta: 'Al cierre', formato: 'numero' },
					{ clave: 'altas', etiqueta: 'Altas', formato: 'numero' },
					{ clave: 'bajas', etiqueta: 'Bajas', formato: 'numero' }
				],
				filas: porDepartamento(personal, rango)
			},
			{
				titulo: 'Bajas por motivo',
				columnas: [
					{ clave: 'motivo', etiqueta: 'Motivo', formato: 'texto' },
					{ clave: 'bajas', etiqueta: 'Bajas', formato: 'numero' }
				],
				filas: porMotivo(actual.bajas)
			}
		]
	};
}

const GENERADORES = {
	ventas,
	rentabilidad,
	cotizaciones: cotizacionesReporte,
	produccion,
	insumos: insumosReporte,
	entregas: entregasReporte,
	personal: personalReporte
} satisfies Record<SeccionReporte, (contexto: Contexto) => Promise<unknown>>;

const soloColumnas = (tabla: Tabla): Tabla => ({
	...tabla,
	filas: tabla.filas.map((fila) =>
		Object.fromEntries(tabla.columnas.map(({ clave }) => [clave, fila[clave] ?? null]))
	)
});

export async function generarReporte(
	seccion: SeccionReporte,
	rango: Rango,
	importes: boolean,
	periodo?: Periodo,
	filtros: FiltrosConsumo = {}
): Promise<Reporte> {
	const contexto: Contexto = {
		rango,
		previo: rangoPrevio(rango, periodo),
		agrupacion: agrupacionPara(rango),
		importes,
		filtros
	};
	const contenido = await GENERADORES[seccion](contexto);
	return {
		seccion,
		rango: contexto.rango,
		previo: contexto.previo,
		agrupacion: contexto.agrupacion,
		...contenido,
		tablas: contenido.tablas.map(soloColumnas)
	};
}

export async function reporteDe({ seccion, periodo, desde, hasta, ...filtros }: ConsultaReporte) {
	const usuario = await requirePermission('reportes', 'view');
	const importes = await puedeVerImportes(usuario, 'reportes');
	const personal = await tienePermiso(usuario, 'personal', 'view');
	const secciones = seccionesHabilitadas(usuario.modulos, { importes, personal });
	if (!secciones.some((s) => s.valor === seccion)) {
		error(404, 'Sección no habilitada');
	}
	const rango = rangoDe(periodo, hoyLocal(), { desde, hasta });
	return generarReporte(seccion, rango, importes, periodo, filtros);
}
