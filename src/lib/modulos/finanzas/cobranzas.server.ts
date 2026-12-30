import { error } from '@sveltejs/kit';
import { and, asc, eq, ilike, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	cheques,
	contactos,
	cuentas_fondos,
	estados,
	facturas,
	movimientos_fondos,
	pagos,
	pedidos,
	recibo_imputaciones,
	recibo_medios,
	recibos
} from '#lib/server/db/schema/index.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { MONEDAS, type Moneda } from '#lib/utils/moneda.ts';
import { fechaDesdeInput, fechaInput } from '#lib/utils/fechas.ts';
import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
import { ajustarAlSaldo, montoAplicado, requiereTipoCambio } from '#lib/modulos/pedidos/pagos.ts';
import { dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import { PEDIDO_SLUG } from '#lib/modulos/pedidos/tipos.ts';
import { ref } from './sql.server';
import { cuentaActiva, describirCheque, registrarMovimientoTx } from './tesoreria.server';
import {
	ETIQUETA_MEDIO,
	formatearFactura,
	formatearRecibo,
	type TipoFactura,
	type TipoMedio
} from './tipos';
import type {
	DatosAnulacion,
	DatosBajaSaldo,
	DatosImputacion,
	DatosRecibo,
	Imputacion,
	ImputacionFactura
} from './cobranzas.schema';

export const pagadoDelPedido = sql<number>`coalesce(${ref(pedidos.anticipo)}, 0) + coalesce((
	select sum(${pagos.monto_aplicado}) from ${pagos} where ${pagos.pedido_id} = ${ref(pedidos.id)}
), 0)`.mapWith(Number);

export const saldoDelPedido =
	sql<number>`${ref(pedidos.precio_total)} - (${pagadoDelPedido})`.mapWith(Number);

export const pedidoCobrable = and(
	eq(pedidos.historico, false),
	ne(estados.slug, PEDIDO_SLUG.CANCELADO)
);

export const esCreditoVenta = sql<boolean>`${ref(facturas.tipo)} like 'NC%'`;

const imputadoFactura = sql<number>`coalesce((
	select sum(ri.importe) from recibo_imputaciones ri
	join recibos r on r.id = ri.recibo_id
	where ri.factura_id = ${ref(facturas.id)} and not r.anulado
), 0)`;

const notasAplicadas = sql<number>`coalesce((
	select sum(nc.total) from facturas nc
	where nc.factura_asociada_id = ${ref(facturas.id)} and nc.estado = 'autorizada' and nc.tipo like 'NC%'
), 0)`;

const asociadaCobrable = sql<boolean>`exists (
	select 1 from facturas a where a.id = ${ref(facturas.factura_asociada_id)} and a.pedido_id is null
)`;

export const saldoFactura = sql<number>`(case when ${esCreditoVenta}
	then ${ref(facturas.total)} - ${ref(facturas.cobrado_previo)} - ${imputadoFactura} - (case when ${asociadaCobrable} then ${ref(facturas.total)} else 0 end)
	else ${ref(facturas.total)} - ${ref(facturas.cobrado_previo)} - ${imputadoFactura} - ${notasAplicadas}
end)`.mapWith(Number);

export const facturaCobrable = and(isNull(facturas.pedido_id), eq(facturas.estado, 'autorizada'));

export const imputadoFacturasRecibo = (reciboId: SQL) => sql<number>`coalesce((
	select sum(case when f.tipo like 'NC%' then -ri.importe else ri.importe end)
	from recibo_imputaciones ri join facturas f on f.id = ri.factura_id
	where ri.recibo_id = ${reciboId}
), 0)`;

export function facturasConSaldo(contactoId: number) {
	return db
		.select({
			id: facturas.id,
			tipo: facturas.tipo,
			punto_venta: facturas.punto_venta,
			numero: facturas.numero,
			fecha: facturas.fecha,
			vencimiento: facturas.fecha_vencimiento_pago,
			total: facturas.total,
			saldo: saldoFactura,
			credito: esCreditoVenta
		})
		.from(facturas)
		.where(and(eq(facturas.contacto_id, contactoId), facturaCobrable, sql`${saldoFactura} > 0.009`))
		.orderBy(asc(facturas.fecha), asc(facturas.id));
}

export const ENTREGAS = ['entregado', 'sin_entregar'] as const;
export const ANTIGUEDADES = ['30', '60', '90', '180', '365'] as const;

const DIA = 86_400_000;

export type FiltrosPendientes = {
	entrega?: (typeof ENTREGAS)[number];
	antiguedad?: (typeof ANTIGUEDADES)[number];
};

export async function pendientesDeClientes({ entrega, antiguedad }: FiltrosPendientes = {}) {
	const [filasPedidos, filasFacturas] = await Promise.all([
		db
			.select({
				id: pedidos.id,
				contacto_id: pedidos.contacto_id,
				codigo: pedidos.numero_pedido,
				fecha: pedidos.fecha_pedido,
				moneda: pedidos.moneda,
				total: pedidos.precio_total,
				saldo: saldoDelPedido,
				estado: estados.nombre,
				slug: estados.slug,
				fecha_prometida: pedidos.fecha_entrega_prometida,
				fecha_entrega: pedidos.fecha_entrega_real
			})
			.from(pedidos)
			.innerJoin(estados, eq(estados.id, pedidos.estado_id))
			.where(and(pedidoCobrable, sql`${saldoDelPedido} > 0.009`)),
		db
			.select({
				id: facturas.id,
				contacto_id: facturas.contacto_id,
				tipo: facturas.tipo,
				punto_venta: facturas.punto_venta,
				numero: facturas.numero,
				fecha: facturas.fecha,
				vencimiento: facturas.fecha_vencimiento_pago,
				total: facturas.total,
				saldo: saldoFactura,
				credito: esCreditoVenta
			})
			.from(facturas)
			.where(and(facturaCobrable, sql`${saldoFactura} > 0.009`))
	]);
	const desde = antiguedad ? Date.now() - Number(antiguedad) * DIA : null;
	const filtrado = !!entrega || !!antiguedad;
	return [
		...filasPedidos.map((p) => ({
			clase: 'pedido' as const,
			id: p.id,
			contacto_id: p.contacto_id,
			codigo: p.codigo,
			fecha: p.fecha,
			moneda: p.moneda,
			total: p.total ?? 0,
			saldo: p.saldo,
			credito: false,
			entregado: p.slug === PEDIDO_SLUG.ENTREGADO,
			estado: p.estado,
			vencimiento: null as Date | null,
			fecha_prometida: p.fecha_prometida,
			fecha_entrega: p.fecha_entrega
		})),
		...filasFacturas.map((f) => ({
			clase: 'factura' as const,
			id: f.id,
			contacto_id: f.contacto_id,
			codigo: formatearFactura(f.tipo, f.punto_venta, f.numero),
			fecha: f.fecha,
			moneda: 'ARS' as const,
			total: f.total,
			saldo: f.saldo,
			credito: f.credito,
			entregado: true,
			estado: f.credito ? 'Nota de crédito' : 'Facturado',
			vencimiento: f.vencimiento,
			fecha_prometida: null as Date | null,
			fecha_entrega: null as Date | null
		}))
	].filter(
		(p) =>
			(!filtrado || !p.credito) &&
			(!entrega || p.entregado === (entrega === 'entregado')) &&
			(desde === null || p.fecha.getTime() <= desde)
	);
}

export type FacturaBloqueada = {
	id: number;
	tipo: string;
	punto_venta: number;
	numero: number | null;
	credito: boolean;
	saldo: number;
};

export async function bloquearFacturas(tx: Tx, contactoId: number, ids: number[]) {
	if (!ids.length) return new Map<number, FacturaBloqueada>();
	const filas = await tx
		.select({
			id: facturas.id,
			tipo: facturas.tipo,
			punto_venta: facturas.punto_venta,
			numero: facturas.numero,
			contacto_id: facturas.contacto_id,
			pedido_id: facturas.pedido_id,
			estado: facturas.estado
		})
		.from(facturas)
		.where(inArray(facturas.id, ids))
		.for('update');
	const saldos = await tx
		.select({ id: facturas.id, saldo: saldoFactura, credito: esCreditoVenta })
		.from(facturas)
		.where(inArray(facturas.id, ids));
	const resultado = new Map<number, FacturaBloqueada>();
	for (const fila of filas) {
		if (fila.contacto_id !== contactoId) error(400, 'Hay una factura de otro cliente');
		if (fila.pedido_id) error(400, 'Esa factura se cobra desde su pedido');
		if (fila.estado !== 'autorizada') error(400, 'Solo se cobran facturas autorizadas');
		const saldo = saldos.find((s) => s.id === fila.id)!;
		resultado.set(fila.id, {
			...fila,
			credito: saldo.credito,
			saldo: redondearPrecio(saldo.saldo)
		});
	}
	for (const id of ids) if (!resultado.has(id)) error(404, 'Factura no encontrada');
	return resultado;
}

export function pedidosConSaldo(contactoId: number) {
	return db
		.select({
			id: pedidos.id,
			numero: pedidos.numero_pedido,
			fecha: pedidos.fecha_pedido,
			moneda: pedidos.moneda,
			tipo_cambio: pedidos.tipo_cambio,
			total: pedidos.precio_total,
			pagado: pagadoDelPedido,
			saldo: saldoDelPedido,
			estado: { nombre: estados.nombre, color: estados.color }
		})
		.from(pedidos)
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(and(eq(pedidos.contacto_id, contactoId), pedidoCobrable, sql`${saldoDelPedido} > 0.009`))
		.orderBy(pedidos.fecha_pedido, pedidos.id);
}

export async function bloquearPedidos(tx: Tx, contactoId: number, ids: number[]) {
	if (!ids.length) return new Map<number, PedidoBloqueado>();
	const filas = await tx
		.select({
			id: pedidos.id,
			numero: pedidos.numero_pedido,
			contacto_id: pedidos.contacto_id,
			moneda: pedidos.moneda,
			total: pedidos.precio_total,
			anticipo: pedidos.anticipo,
			historico: pedidos.historico,
			estado: estados.slug
		})
		.from(pedidos)
		.innerJoin(estados, eq(estados.id, pedidos.estado_id))
		.where(inArray(pedidos.id, ids))
		.for('update', { of: pedidos });
	const pagado = await tx
		.select({
			pedido_id: pagos.pedido_id,
			total: sql<number>`coalesce(sum(${pagos.monto_aplicado}), 0)`.mapWith(Number)
		})
		.from(pagos)
		.where(inArray(pagos.pedido_id, ids))
		.groupBy(pagos.pedido_id);
	const pagadoPor = new Map(pagado.map((fila) => [fila.pedido_id, fila.total]));
	const resultado = new Map<number, PedidoBloqueado>();
	for (const fila of filas) {
		if (fila.contacto_id !== contactoId) error(400, `${fila.numero} es de otro cliente`);
		if (fila.estado === PEDIDO_SLUG.CANCELADO) error(400, `${fila.numero} está cancelado`);
		if (fila.historico) error(400, `${fila.numero} es histórico y no admite cobros`);
		const saldo = redondearPrecio(
			(fila.total ?? 0) - (fila.anticipo ?? 0) - (pagadoPor.get(fila.id) ?? 0)
		);
		resultado.set(fila.id, { ...fila, saldo });
	}
	for (const id of ids) if (!resultado.has(id)) error(404, 'Pedido no encontrado');
	return resultado;
}

export type PedidoBloqueado = {
	id: number;
	numero: string;
	moneda: 'USD' | 'ARS';
	saldo: number;
};

export async function clienteExiste(tx: Tx, contactoId: number) {
	const [cliente] = await tx
		.select({ id: contactos.id, razon_social: contactos.razon_social })
		.from(contactos)
		.where(eq(contactos.id, contactoId));
	if (!cliente) error(404, 'Cliente no encontrado');
	return cliente;
}

const NUMERO_RECIBO_EXTERNO = 800000;

function validarFacturas(imputaciones: ImputacionFactura[]) {
	const repetidas = new Set<number>();
	for (const imputacion of imputaciones) {
		if (repetidas.has(imputacion.factura_id)) error(400, 'Hay una factura imputada dos veces');
		repetidas.add(imputacion.factura_id);
	}
}

async function imputarFacturasTx(
	tx: Tx,
	recibo: { id: number; numero: number; moneda: Moneda },
	imputaciones: ImputacionFactura[],
	bloqueadas: Map<number, FacturaBloqueada>
) {
	if (imputaciones.length && recibo.moneda !== 'ARS') {
		error(400, 'Las facturas se cobran con recibos en pesos');
	}
	for (const imputacion of imputaciones) {
		const factura = bloqueadas.get(imputacion.factura_id)!;
		if (factura.credito) error(400, 'Las notas de crédito no se cobran');
		const importe = redondearPrecio(imputacion.importe);
		if (importe > factura.saldo + 0.01) {
			error(
				400,
				`${formatearFactura(factura.tipo as TipoFactura, factura.punto_venta, factura.numero)}: el saldo es ${formatearMoneda(factura.saldo, 'ARS')}`
			);
		}
		await tx.insert(recibo_imputaciones).values({
			recibo_id: recibo.id,
			factura_id: factura.id,
			importe: Math.min(importe, factura.saldo)
		});
		factura.saldo = redondearPrecio(factura.saldo - importe);
	}
}

async function tipoDeCambio(
	moneda: Moneda,
	pedidosImputados: Iterable<PedidoBloqueado>,
	indicado?: number
) {
	const hace = [...pedidosImputados].some((pedido) => requiereTipoCambio(moneda, pedido.moneda));
	if (!hace) return indicado ?? null;
	const valor = indicado ?? (await dolarBNA())?.venta ?? null;
	if (!valor) error(400, 'No se pudo obtener el dólar BNA. Ingresá el tipo de cambio.');
	return valor;
}

async function imputarTx(
	tx: Tx,
	recibo: { id: number; numero: number; moneda: Moneda; tipo_cambio: number | null; fecha: Date },
	imputaciones: Imputacion[],
	pedidosBloqueados: Map<number, PedidoBloqueado>,
	metodo: string,
	usuarioId: number
) {
	for (const imputacion of imputaciones) {
		const pedido = pedidosBloqueados.get(imputacion.pedido_id)!;
		const aplicado = ajustarAlSaldo(
			montoAplicado(
				{ monto: imputacion.importe, moneda: recibo.moneda, tipo_cambio: recibo.tipo_cambio },
				pedido.moneda
			),
			pedido.saldo
		);
		if (aplicado > pedido.saldo + 0.01) {
			error(
				400,
				`${pedido.numero}: se imputan ${formatearMoneda(aplicado, pedido.moneda)} y el saldo es ${formatearMoneda(pedido.saldo, pedido.moneda)}`
			);
		}
		await tx.insert(pagos).values({
			pedido_id: pedido.id,
			monto: redondearPrecio(imputacion.importe),
			moneda: recibo.moneda,
			tipo_cambio: requiereTipoCambio(recibo.moneda, pedido.moneda) ? recibo.tipo_cambio : null,
			monto_aplicado: aplicado,
			recibo: formatearRecibo(recibo.numero),
			recibo_id: recibo.id,
			fecha_pago: recibo.fecha,
			metodo_pago: metodo
		});
		pedido.saldo = redondearPrecio(pedido.saldo - aplicado);
		await registrarAuditoria(tx, {
			entidad: 'pedido',
			entidadId: pedido.id,
			usuarioId,
			accion: 'pago',
			detalle: `${formatearRecibo(recibo.numero)}: ${formatearMoneda(imputacion.importe, recibo.moneda)} aplicados (${formatearMoneda(aplicado, pedido.moneda)})`
		});
	}
}

function metodoDelRecibo(tipos: TipoMedio[]) {
	const distintos = [...new Set(tipos.filter((tipo) => tipo !== 'retencion'))];
	if (distintos.length === 1) return distintos[0] === 'tarjeta' ? 'cuotas' : distintos[0];
	return 'varios';
}

async function siguienteNumeroRecibo(tx: Tx) {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext('recibos'))`);
	const [{ siguiente }] = await tx
		.select({
			siguiente:
				sql<number>`coalesce(max(${recibos.numero}) filter (where ${recibos.numero} < ${NUMERO_RECIBO_EXTERNO}), 0) + 1`.mapWith(
					Number
				)
		})
		.from(recibos);
	return siguiente;
}

export async function crearReciboTx(tx: Tx, data: DatosRecibo, usuarioId: number) {
	const total = redondearPrecio(data.medios.reduce((suma, medio) => suma + medio.importe, 0));
	const imputado = redondearPrecio(
		[...data.imputaciones, ...data.facturas].reduce((suma, i) => suma + i.importe, 0)
	);
	if (imputado > total + 0.01) error(400, 'Lo imputado supera el total del recibo');
	validarFacturas(data.facturas);
	const repetidos = new Set<number>();
	for (const imputacion of data.imputaciones) {
		if (repetidos.has(imputacion.pedido_id)) error(400, 'Hay un pedido imputado dos veces');
		repetidos.add(imputacion.pedido_id);
	}

	const cliente = await clienteExiste(tx, data.contacto_id);
	const pedidosBloqueados = await bloquearPedidos(
		tx,
		data.contacto_id,
		data.imputaciones.map((i) => i.pedido_id)
	);
	const facturasBloqueadas = await bloquearFacturas(
		tx,
		data.contacto_id,
		data.facturas.map((i) => i.factura_id)
	);
	const tipoCambio = await tipoDeCambio(data.moneda, pedidosBloqueados.values(), data.tipo_cambio);
	const siguiente = await siguienteNumeroRecibo(tx);
	const fecha = fechaDesdeInput(data.fecha);
	const [recibo] = await tx
		.insert(recibos)
		.values({
			numero: siguiente,
			contacto_id: data.contacto_id,
			fecha,
			moneda: data.moneda,
			tipo_cambio: tipoCambio,
			total,
			comprobante_externo: data.comprobante_externo || null,
			observaciones: data.observaciones || null,
			usuario_id: usuarioId
		})
		.returning();
	const etiqueta = `${formatearRecibo(recibo.numero)} · ${cliente.razon_social}`;
	const cuentas = new Set<number>();

	for (const medio of data.medios) {
		if (medio.tipo === 'cheque') {
			const [cheque] = await tx
				.insert(cheques)
				.values({
					tipo: 'tercero',
					electronico: medio.cheque.electronico,
					banco: medio.cheque.banco,
					numero: medio.cheque.numero,
					librador: medio.cheque.librador || cliente.razon_social,
					cuit_librador: medio.cheque.cuit_librador || null,
					fecha_emision: medio.cheque.fecha_emision
						? fechaDesdeInput(medio.cheque.fecha_emision)
						: null,
					fecha_pago: fechaDesdeInput(medio.cheque.fecha_pago),
					importe: redondearPrecio(medio.importe),
					moneda: data.moneda,
					estado: 'en_cartera',
					fecha_estado: fecha,
					contacto_id: data.contacto_id,
					recibo_id: recibo.id
				})
				.returning();
			await tx.insert(recibo_medios).values({
				recibo_id: recibo.id,
				tipo: 'cheque',
				importe: redondearPrecio(medio.importe),
				cheque_id: cheque.id,
				detalle: describirCheque(cheque)
			});
			continue;
		}
		if (medio.tipo === 'retencion') {
			await tx.insert(recibo_medios).values({
				recibo_id: recibo.id,
				tipo: 'retencion',
				importe: redondearPrecio(medio.importe),
				impuesto: medio.impuesto,
				certificado: medio.certificado || null
			});
			continue;
		}
		const cuenta = await cuentaActiva(tx, medio.cuenta_id, { moneda: data.moneda });
		cuentas.add(cuenta.id);
		await tx.insert(recibo_medios).values({
			recibo_id: recibo.id,
			tipo: medio.tipo,
			importe: redondearPrecio(medio.importe),
			cuenta_id: cuenta.id,
			detalle: medio.detalle || null
		});
		await registrarMovimientoTx(tx, {
			cuenta,
			fecha,
			importe: redondearPrecio(medio.importe),
			tipo: 'cobranza',
			descripcion: `${ETIQUETA_MEDIO[medio.tipo]} · ${etiqueta}`,
			usuarioId,
			reciboId: recibo.id
		});
	}

	await imputarTx(
		tx,
		{ ...recibo, tipo_cambio: tipoCambio },
		data.imputaciones,
		pedidosBloqueados,
		metodoDelRecibo(data.medios.map((m) => m.tipo)),
		usuarioId
	);
	await imputarFacturasTx(tx, recibo, data.facturas, facturasBloqueadas);
	return { id: recibo.id, cuentas: [...cuentas], pedidos: [...pedidosBloqueados.values()] };
}

export async function darDeBajaSaldoTx(tx: Tx, data: DatosBajaSaldo, usuarioId: number) {
	const pedidosElegidos = [...new Set(data.pedidos)];
	const facturasElegidas = [...new Set(data.facturas)];
	await clienteExiste(tx, data.contacto_id);
	const pedidosBloqueados = await bloquearPedidos(tx, data.contacto_id, pedidosElegidos);
	const facturasBloqueadas = await bloquearFacturas(tx, data.contacto_id, facturasElegidas);
	const fecha = fechaDesdeInput(fechaInput());
	for (const moneda of MONEDAS) {
		const imputaciones = [...pedidosBloqueados.values()]
			.filter((p) => p.moneda === moneda && p.saldo > 0)
			.map((p) => ({ pedido_id: p.id, importe: p.saldo }));
		const enFacturas =
			moneda === 'ARS'
				? [...facturasBloqueadas.values()]
						.filter((f) => f.saldo > 0)
						.map((f) => ({ factura_id: f.id, importe: f.saldo }))
				: [];
		const total = redondearPrecio(
			[...imputaciones, ...enFacturas].reduce((suma, i) => suma + i.importe, 0)
		);
		if (total <= 0) continue;
		const [recibo] = await tx
			.insert(recibos)
			.values({
				numero: await siguienteNumeroRecibo(tx),
				contacto_id: data.contacto_id,
				fecha,
				moneda,
				total,
				ajuste: true,
				observaciones: data.motivo,
				usuario_id: usuarioId
			})
			.returning();
		await tx
			.insert(recibo_medios)
			.values({ recibo_id: recibo.id, tipo: 'ajuste', importe: total, detalle: data.motivo });
		await imputarTx(tx, recibo, imputaciones, pedidosBloqueados, 'ajuste de saldo', usuarioId);
		await imputarFacturasTx(tx, recibo, enFacturas, facturasBloqueadas);
	}
	return [...pedidosBloqueados.values()];
}

export async function imputarReciboTx(tx: Tx, data: DatosImputacion, usuarioId: number) {
	const [recibo] = await tx
		.select()
		.from(recibos)
		.where(eq(recibos.id, data.recibo_id))
		.for('update');
	if (!recibo) error(404, 'Recibo no encontrado');
	if (recibo.anulado) error(400, 'El recibo está anulado');
	validarFacturas(data.facturas);
	const [{ usado }] = await tx
		.select({
			usado:
				sql<number>`coalesce(sum(${pagos.monto}), 0) + ${imputadoFacturasRecibo(sql`${recibo.id}`)}`.mapWith(
					Number
				)
		})
		.from(pagos)
		.where(eq(pagos.recibo_id, recibo.id));
	const disponible = redondearPrecio(recibo.total - usado);
	const pedido = redondearPrecio(
		[...data.imputaciones, ...data.facturas].reduce((s, i) => s + i.importe, 0)
	);
	if (pedido > disponible + 0.01) {
		error(400, `El recibo tiene ${formatearMoneda(disponible, recibo.moneda)} sin imputar`);
	}
	const pedidosBloqueados = await bloquearPedidos(
		tx,
		recibo.contacto_id,
		data.imputaciones.map((i) => i.pedido_id)
	);
	const tipoCambio =
		recibo.tipo_cambio ?? (await tipoDeCambio(recibo.moneda, pedidosBloqueados.values()));
	if (tipoCambio && !recibo.tipo_cambio) {
		await tx.update(recibos).set({ tipo_cambio: tipoCambio }).where(eq(recibos.id, recibo.id));
	}
	const medios = await tx
		.select({ tipo: recibo_medios.tipo })
		.from(recibo_medios)
		.where(eq(recibo_medios.recibo_id, recibo.id));
	await imputarTx(
		tx,
		{ ...recibo, tipo_cambio: tipoCambio },
		data.imputaciones,
		pedidosBloqueados,
		metodoDelRecibo(medios.map((m) => m.tipo)),
		usuarioId
	);
	const facturasBloqueadas = await bloquearFacturas(
		tx,
		recibo.contacto_id,
		data.facturas.map((i) => i.factura_id)
	);
	await imputarFacturasTx(tx, recibo, data.facturas, facturasBloqueadas);
	return { contacto: recibo.contacto_id, pedidos: [...pedidosBloqueados.values()] };
}

export async function anularReciboTx(tx: Tx, data: DatosAnulacion, usuarioId: number) {
	const [recibo] = await tx
		.select()
		.from(recibos)
		.where(eq(recibos.id, data.recibo_id))
		.for('update');
	if (!recibo) error(404, 'Recibo no encontrado');
	if (recibo.anulado) error(400, 'El recibo ya está anulado');
	const chequesRecibo = await tx
		.select()
		.from(cheques)
		.where(eq(cheques.recibo_id, recibo.id))
		.for('update');
	const usado = chequesRecibo.find((cheque) => cheque.estado !== 'en_cartera');
	if (usado) {
		error(400, `${describirCheque(usado)} ya no está en cartera: deshacé su movimiento primero`);
	}
	const movimientos = await tx
		.select({
			id: movimientos_fondos.id,
			cuenta_id: movimientos_fondos.cuenta_id,
			conciliado: movimientos_fondos.conciliado,
			tipo_cuenta: cuentas_fondos.tipo
		})
		.from(movimientos_fondos)
		.innerJoin(cuentas_fondos, eq(cuentas_fondos.id, movimientos_fondos.cuenta_id))
		.where(eq(movimientos_fondos.recibo_id, recibo.id));
	if (movimientos.some((m) => m.conciliado && m.tipo_cuenta !== 'caja')) {
		error(400, 'La transferencia ya está conciliada en el banco: desconciliála primero');
	}
	const pagosRecibo = await tx
		.select({ id: pagos.id, pedido_id: pagos.pedido_id, monto: pagos.monto })
		.from(pagos)
		.where(eq(pagos.recibo_id, recibo.id));
	await tx.delete(pagos).where(eq(pagos.recibo_id, recibo.id));
	await tx.delete(recibo_imputaciones).where(eq(recibo_imputaciones.recibo_id, recibo.id));
	await tx.delete(movimientos_fondos).where(eq(movimientos_fondos.recibo_id, recibo.id));
	if (chequesRecibo.length) {
		await tx
			.update(cheques)
			.set({ estado: 'anulado', fecha_estado: new Date() })
			.where(
				inArray(
					cheques.id,
					chequesRecibo.map((c) => c.id)
				)
			);
	}
	await tx
		.update(recibos)
		.set({ anulado: true, motivo_anulacion: data.motivo })
		.where(eq(recibos.id, recibo.id));
	for (const pago of pagosRecibo) {
		await registrarAuditoria(tx, {
			entidad: 'pedido',
			entidadId: pago.pedido_id,
			usuarioId,
			accion: 'pago_eliminado',
			detalle: `${formatearRecibo(recibo.numero)} anulado (${formatearMoneda(pago.monto, recibo.moneda)}): ${data.motivo}`
		});
	}
	return {
		contacto: recibo.contacto_id,
		cuentas: [...new Set(movimientos.map((m) => m.cuenta_id))],
		pedidos: pagosRecibo.map((p) => ({ id: p.pedido_id }))
	};
}

export const imputadoRecibo =
	sql<number>`(coalesce((select sum(${ref(pagos.monto)}) from ${pagos} where ${ref(pagos.recibo_id)} = ${ref(recibos.id)}), 0) + ${imputadoFacturasRecibo(ref(recibos.id))})`.mapWith(
		Number
	);

function recibosACuenta() {
	return db
		.select({
			id: recibos.id,
			contacto_id: recibos.contacto_id,
			numero: recibos.numero,
			fecha: recibos.fecha,
			moneda: recibos.moneda,
			total: recibos.total,
			saldo: sql<number>`${recibos.total} - ${imputadoRecibo}`.mapWith(Number)
		})
		.from(recibos)
		.where(and(eq(recibos.anulado, false), sql`${recibos.total} - ${imputadoRecibo} > 0.009`));
}

type FiltrosCuentas = FiltrosPendientes & { busqueda: string };

export async function pendientesPorCliente(filtros: FiltrosCuentas) {
	const filtrado = !!filtros.entrega || !!filtros.antiguedad;
	const [pendientes, aCuenta] = await Promise.all([
		pendientesDeClientes(filtros),
		filtrado ? [] : recibosACuenta()
	]);
	const filas = [
		...pendientes.map((p) => ({ ...p, saldo: p.credito ? -p.saldo : p.saldo })),
		...aCuenta.map((r) => ({
			clase: 'recibo' as const,
			id: r.id,
			contacto_id: r.contacto_id,
			codigo: formatearRecibo(r.numero),
			fecha: r.fecha,
			moneda: r.moneda,
			total: r.total,
			saldo: -r.saldo,
			credito: true,
			entregado: false,
			estado: 'A cuenta',
			vencimiento: null,
			fecha_prometida: null,
			fecha_entrega: null
		}))
	];
	const ids = [...new Set(filas.map((f) => f.contacto_id))];
	if (!ids.length) return [];
	const clientes = await db
		.select({ id: contactos.id, razon_social: contactos.razon_social, cuit: contactos.cuit })
		.from(contactos)
		.where(
			and(
				inArray(contactos.id, ids),
				filtros.busqueda ? ilike(contactos.razon_social, `%${filtros.busqueda}%`) : undefined
			)
		);
	const porId = new Map(clientes.map((c) => [c.id, c]));
	return filas
		.filter((f) => porId.has(f.contacto_id))
		.map((f) => {
			const cliente = porId.get(f.contacto_id)!;
			return { ...f, cliente: cliente.razon_social, cuit: cliente.cuit };
		})
		.sort((a, b) => a.cliente.localeCompare(b.cliente) || a.fecha.getTime() - b.fecha.getTime());
}

export async function cuentasDeClientes(filtros: FiltrosCuentas) {
	const filtrado = !!filtros.entrega || !!filtros.antiguedad;
	const termino = filtros.busqueda ? `%${filtros.busqueda}%` : null;
	const [pendientes, favor, rechazados, cartera] = await Promise.all([
		pendientesDeClientes(filtros),
		filtrado ? [] : recibosACuenta(),
		filtrado
			? []
			: db
					.select({
						contacto_id: cheques.contacto_id,
						moneda: cheques.moneda,
						saldo: sql<number>`sum(${cheques.importe})`.mapWith(Number)
					})
					.from(cheques)
					.where(and(eq(cheques.tipo, 'tercero'), eq(cheques.estado, 'rechazado')))
					.groupBy(cheques.contacto_id, cheques.moneda),
		db
			.select({
				contacto_id: cheques.contacto_id,
				saldo: sql<number>`sum(${cheques.importe})`.mapWith(Number)
			})
			.from(cheques)
			.where(
				and(eq(cheques.tipo, 'tercero'), inArray(cheques.estado, ['en_cartera', 'depositado']))
			)
			.groupBy(cheques.contacto_id)
	]);

	type Fila = {
		contacto_id: number;
		deuda: Record<Moneda, number>;
		a_favor: Record<Moneda, number>;
		sin_entregar: Record<Moneda, number>;
		rechazados: number;
		pedidos: number;
		facturas: number;
		mas_antiguo: Date | null;
		cheques: number;
	};
	const filas = new Map<number, Fila>();
	const fila = (id: number) => {
		if (!filas.has(id)) {
			filas.set(id, {
				contacto_id: id,
				deuda: { USD: 0, ARS: 0 },
				a_favor: { USD: 0, ARS: 0 },
				sin_entregar: { USD: 0, ARS: 0 },
				rechazados: 0,
				pedidos: 0,
				facturas: 0,
				mas_antiguo: null,
				cheques: 0
			});
		}
		return filas.get(id)!;
	};
	for (const p of pendientes) {
		const f = fila(p.contacto_id);
		if (p.credito) {
			f.a_favor[p.moneda] += p.saldo;
			continue;
		}
		f.deuda[p.moneda] += p.saldo;
		if (!p.entregado) f.sin_entregar[p.moneda] += p.saldo;
		if (p.clase === 'pedido') f.pedidos += 1;
		else f.facturas += 1;
		if (!f.mas_antiguo || p.fecha < f.mas_antiguo) f.mas_antiguo = p.fecha;
	}
	for (const r of favor) fila(r.contacto_id).a_favor[r.moneda] += r.saldo;
	for (const c of rechazados) if (c.contacto_id) fila(c.contacto_id).deuda[c.moneda] += c.saldo;
	for (const c of rechazados) if (c.contacto_id) fila(c.contacto_id).rechazados += c.saldo;
	for (const c of cartera) {
		if (c.contacto_id && (!filtrado || filas.has(c.contacto_id))) {
			fila(c.contacto_id).cheques = c.saldo;
		}
	}
	const ids = [...filas.keys()];
	const nombres = ids.length
		? await db
				.select({ id: contactos.id, razon_social: contactos.razon_social, cuit: contactos.cuit })
				.from(contactos)
				.where(
					and(
						inArray(contactos.id, ids),
						termino ? ilike(contactos.razon_social, termino) : undefined
					)
				)
		: [];
	return nombres
		.map((contacto) => {
			const f = filas.get(contacto.id)!;
			return {
				...f,
				cliente: contacto.razon_social,
				cuit: contacto.cuit,
				neto: {
					USD: redondearPrecio(f.deuda.USD - f.a_favor.USD),
					ARS: redondearPrecio(f.deuda.ARS - f.a_favor.ARS)
				}
			};
		})
		.sort((a, b) => b.neto.USD - a.neto.USD || b.neto.ARS - a.neto.ARS);
}

const LIMITE_SELECTOR = 500;

export async function clientesParaElegir({
	busqueda,
	incluir
}: {
	busqueda?: string;
	incluir?: number;
}) {
	const termino = busqueda ? `%${busqueda}%` : null;
	const pendientes = await pendientesDeClientes();
	const deudores = [...new Set(pendientes.filter((p) => !p.credito).map((p) => p.contacto_id))];
	const debe = deudores.length ? inArray(contactos.id, deudores) : sql`false`;
	return db
		.select({
			id: contactos.id,
			razon_social: contactos.razon_social,
			cuit: contactos.cuit,
			con_saldo: sql<boolean>`${debe}`
		})
		.from(contactos)
		.where(
			incluir && !busqueda
				? sql`${contactos.id} = ${incluir} or ${contactos.es_cliente}`
				: and(
						eq(contactos.es_cliente, true),
						termino
							? sql`(${contactos.razon_social} ilike ${termino} or ${contactos.cuit} ilike ${termino})`
							: undefined
					)
		)
		.orderBy(
			sql`${contactos.id} = ${incluir ?? 0} desc`,
			sql`(${debe}) is true desc`,
			contactos.razon_social
		)
		.limit(LIMITE_SELECTOR);
}
