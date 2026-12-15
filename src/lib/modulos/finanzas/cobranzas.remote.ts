import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { condicionPeriodo, direction, ordenSegun } from '#lib/server/listados.ts';
import { ORDEN_RECIBOS, TIPOS_MEDIO } from './tipos';
import { and, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import * as v from 'valibot';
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
	recibos,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { MONEDAS, TIPO_CAMBIO_MINIMO, type Moneda } from '#lib/utils/moneda.ts';
import { fechaDesdeInput, fechaInput } from '#lib/utils/fechas.ts';
import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
import { ajustarAlSaldo, montoAplicado, requiereTipoCambio } from '#lib/modulos/pedidos/pagos.ts';
import { avisarPago } from '#lib/modulos/pedidos/avisos.server.ts';
import { dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import { getHistorialPedido, getPedidoById } from '#lib/modulos/pedidos/pedidos.remote.ts';
import { getPagosByPedido } from '#lib/modulos/pedidos/facturacion.remote.ts';
import {
	ANTIGUEDADES,
	ENTREGAS,
	bloquearFacturas,
	bloquearPedidos,
	clienteExiste,
	esCreditoVenta,
	facturasConSaldo,
	imputadoFacturasRecibo,
	type FacturaBloqueada,
	pagadoDelPedido,
	pedidoCobrable,
	pedidosConSaldo,
	pendientesDeClientes,
	type PedidoBloqueado
} from './cobranzas.server';
import { cuentaActiva, describirCheque, registrarMovimientoTx } from './tesoreria.server';
import {
	getCuentas,
	getMovimientos,
	getResumenCheques,
	getUltimosMovimientos
} from './tesoreria.remote';
import {
	ETIQUETA_MEDIO,
	IMPUESTOS_RETENCION,
	formatearFactura,
	formatearRecibo,
	type TipoFactura,
	type TipoMedio
} from './tipos';
import { ref } from './sql.server';

const NUMERO_RECIBO_EXTERNO = 800000;
const LIMITE_SELECTOR = 500;

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));
const importe = v.pipe(v.number(), v.gtValue(0, 'Cada importe debe ser mayor a cero'));

const MedioSchema = v.variant('tipo', [
	v.object({
		tipo: v.picklist(['efectivo', 'transferencia', 'tarjeta']),
		importe,
		cuenta_id: v.number('Elegí la cuenta donde entra el dinero'),
		detalle: texto(120)
	}),
	v.object({
		tipo: v.literal('cheque'),
		importe,
		cheque: v.object({
			electronico: v.optional(v.boolean(), false),
			banco: v.pipe(
				v.string(),
				v.trim(),
				v.nonEmpty('Indicá el banco del cheque'),
				v.maxLength(80)
			),
			numero: v.pipe(
				v.string(),
				v.trim(),
				v.nonEmpty('Indicá el número del cheque'),
				v.maxLength(30)
			),
			librador: texto(120),
			cuit_librador: texto(13),
			fecha_emision: v.optional(fechaTexto),
			fecha_pago: fechaTexto
		})
	}),
	v.object({
		tipo: v.literal('retencion'),
		importe,
		impuesto: v.picklist(IMPUESTOS_RETENCION),
		certificado: texto(60)
	})
]);

const ImputacionSchema = v.object({ pedido_id: v.number(), importe });
const ImputacionFacturaSchema = v.object({ factura_id: v.number(), importe });

const ReciboSchema = v.object({
	contacto_id: v.number('Elegí el cliente'),
	fecha: fechaTexto,
	moneda: v.picklist(MONEDAS),
	tipo_cambio: v.optional(
		v.pipe(v.number(), v.minValue(TIPO_CAMBIO_MINIMO, 'El tipo de cambio parece incorrecto'))
	),
	comprobante_externo: texto(40),
	observaciones: texto(500),
	medios: v.pipe(v.array(MedioSchema), v.minLength(1, 'Agregá al menos un medio de cobro')),
	imputaciones: v.optional(v.array(ImputacionSchema), []),
	facturas: v.optional(v.array(ImputacionFacturaSchema), [])
});

type Imputacion = v.InferOutput<typeof ImputacionSchema>;
type ImputacionFactura = v.InferOutput<typeof ImputacionFacturaSchema>;

export const getClientes = query(
	v.object({ busqueda: v.optional(v.string(), ''), incluir: v.optional(v.number()) }),
	async ({ busqueda, incluir }) => {
		await requirePermission('finanzas', 'view');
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
				sql`${debe} desc`,
				contactos.razon_social
			)
			.limit(LIMITE_SELECTOR);
	}
);

export const getPedidosConSaldo = query(v.number(), async (contactoId) => {
	await requirePermission('finanzas', 'view');
	return pedidosConSaldo(contactoId);
});

export const getFacturasConSaldo = query(v.number(), async (contactoId) => {
	await requirePermission('finanzas', 'view');
	const filas = await facturasConSaldo(contactoId);
	return filas
		.filter((f) => !f.credito)
		.map((f) => ({
			...f,
			codigo: formatearFactura(f.tipo as TipoFactura, f.punto_venta, f.numero)
		}));
});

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

export const crearRecibo = command(ReciboSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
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

	const resultado = await db.transaction(async (tx) => {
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
		const tipoCambio = await tipoDeCambio(
			data.moneda,
			pedidosBloqueados.values(),
			data.tipo_cambio
		);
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
				usuario_id: user.id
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
				usuarioId: user.id,
				reciboId: recibo.id
			});
		}

		await imputarTx(
			tx,
			{ ...recibo, tipo_cambio: tipoCambio },
			data.imputaciones,
			pedidosBloqueados,
			metodoDelRecibo(data.medios.map((m) => m.tipo)),
			user.id
		);
		await imputarFacturasTx(tx, recibo, data.facturas, facturasBloqueadas);
		return { id: recibo.id, cuentas: [...cuentas], pedidos: [...pedidosBloqueados.values()] };
	});

	for (const pedido of resultado.pedidos) {
		const imputacion = data.imputaciones.find((i) => i.pedido_id === pedido.id)!;
		await avisarPago(pedido.id, imputacion.importe, data.moneda, user.id);
	}
	await refrescarCobranza(data.contacto_id, resultado.cuentas, resultado.pedidos);
	return { id: resultado.id };
});

const BajaSaldoSchema = v.pipe(
	v.object({
		contacto_id: v.number(),
		motivo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el motivo'), v.maxLength(200)),
		pedidos: v.array(v.number()),
		facturas: v.array(v.number())
	}),
	v.check((data) => data.pedidos.length + data.facturas.length > 0, 'Elegí qué dar de baja')
);

export const darDeBajaSaldo = command(BajaSaldoSchema, async (data) => {
	const user = await requirePermission('finanzas', 'delete');
	const pedidosElegidos = [...new Set(data.pedidos)];
	const facturasElegidas = [...new Set(data.facturas)];
	const afectados = await db.transaction(async (tx) => {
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
					usuario_id: user.id
				})
				.returning();
			await tx
				.insert(recibo_medios)
				.values({ recibo_id: recibo.id, tipo: 'ajuste', importe: total, detalle: data.motivo });
			await imputarTx(tx, recibo, imputaciones, pedidosBloqueados, 'ajuste de saldo', user.id);
			await imputarFacturasTx(tx, recibo, enFacturas, facturasBloqueadas);
		}
		return [...pedidosBloqueados.values()];
	});
	await refrescarCobranza(data.contacto_id, [], afectados);
});

const ImputarSchema = v.pipe(
	v.object({
		recibo_id: v.number(),
		imputaciones: v.optional(v.array(ImputacionSchema), []),
		facturas: v.optional(v.array(ImputacionFacturaSchema), [])
	}),
	v.check((data) => data.imputaciones.length + data.facturas.length > 0, 'Elegí qué imputar')
);

export const imputarRecibo = command(ImputarSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const resultado = await db.transaction(async (tx) => {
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
			user.id
		);
		const facturasBloqueadas = await bloquearFacturas(
			tx,
			recibo.contacto_id,
			data.facturas.map((i) => i.factura_id)
		);
		await imputarFacturasTx(tx, recibo, data.facturas, facturasBloqueadas);
		return { contacto: recibo.contacto_id, pedidos: [...pedidosBloqueados.values()] };
	});
	await refrescarCobranza(resultado.contacto, [], resultado.pedidos);
	await getRecibo(data.recibo_id).refresh();
});

const AnularSchema = v.object({
	recibo_id: v.number(),
	motivo: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el motivo'), v.maxLength(200))
});

export const anularRecibo = command(AnularSchema, async (data) => {
	const user = await requirePermission('finanzas', 'delete');
	const resultado = await db.transaction(async (tx) => {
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
		if (movimientos.some((m) => m.conciliado && m.tipo_cuenta === 'banco')) {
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
				usuarioId: user.id,
				accion: 'pago_eliminado',
				detalle: `${formatearRecibo(recibo.numero)} anulado (${formatearMoneda(pago.monto, recibo.moneda)}): ${data.motivo}`
			});
		}
		return {
			contacto: recibo.contacto_id,
			cuentas: [...new Set(movimientos.map((m) => m.cuenta_id))],
			pedidos: pagosRecibo.map((p) => ({ id: p.pedido_id }))
		};
	});
	await refrescarCobranza(resultado.contacto, resultado.cuentas, resultado.pedidos);
	await Promise.all([getRecibo(data.recibo_id).refresh(), refrescarCheques()]);
});

const RecibosSchema = v.object({
	busqueda: texto(80),
	contacto_id: v.optional(v.number()),
	medios: v.optional(v.array(v.picklist(TIPOS_MEDIO))),
	sort: v.optional(v.picklist(ORDEN_RECIBOS)),
	monedas: v.optional(v.array(v.picklist(MONEDAS))),
	fecha: v.optional(v.string()),
	direction,
	exportar: v.optional(v.boolean()),
	pagina: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
});

const imputadoRecibo =
	sql<number>`(coalesce((select sum(${ref(pagos.monto)}) from ${pagos} where ${ref(pagos.recibo_id)} = ${ref(recibos.id)}), 0) + ${imputadoFacturasRecibo(ref(recibos.id))})`.mapWith(
		Number
	);

export const getRecibos = query(RecibosSchema, async (filtros) => {
	const { busqueda, contacto_id, pagina } = filtros;
	await requirePermission('finanzas', 'view');
	const limite = filtros.exportar ? 20000 : 50;
	const numero = Number(busqueda.replace(/\D/g, ''));
	const condicion = and(
		contacto_id ? eq(recibos.contacto_id, contacto_id) : undefined,
		busqueda
			? sql`(${contactos.razon_social} ilike ${`%${busqueda}%`} or ${recibos.comprobante_externo} ilike ${`%${busqueda}%`}${numero ? sql` or ${recibos.numero} = ${numero}` : sql``})`
			: undefined,
		filtros.monedas?.length ? inArray(recibos.moneda, filtros.monedas) : undefined,
		filtros.medios?.length
			? sql`exists (select 1 from ${recibo_medios} where ${recibo_medios.recibo_id} = ${recibos.id} and ${inArray(recibo_medios.tipo, filtros.medios)})`
			: undefined,
		condicionPeriodo(recibos.fecha, filtros.fecha)
	);
	const columnasOrden = {
		numero: [recibos.numero],
		fecha: [recibos.fecha],
		cliente: [sql`lower(${contactos.razon_social})`],
		total: [recibos.total]
	};
	const [filas, totales] = await Promise.all([
		db
			.select({
				id: recibos.id,
				numero: recibos.numero,
				fecha: recibos.fecha,
				moneda: recibos.moneda,
				total: recibos.total,
				anulado: recibos.anulado,
				ajuste: recibos.ajuste,
				comprobante_externo: recibos.comprobante_externo,
				cliente: contactos.razon_social,
				contacto_id: recibos.contacto_id,
				imputado: imputadoRecibo,
				medios: sql<
					string[]
				>`coalesce((select array_agg(distinct ${ref(recibo_medios.tipo)}) from ${recibo_medios} where ${ref(recibo_medios.recibo_id)} = ${ref(recibos.id)}), '{}')`
			})
			.from(recibos)
			.innerJoin(contactos, eq(contactos.id, recibos.contacto_id))
			.where(condicion)
			.orderBy(
				...(ordenSegun(columnasOrden, filtros.sort, filtros.direction) ?? []),
				desc(recibos.numero)
			)
			.limit(limite)
			.offset((pagina - 1) * limite),
		db
			.select({
				moneda: recibos.moneda,
				cantidad: sql<number>`count(*)`.mapWith(Number),
				importe:
					sql<number>`coalesce(sum(${recibos.total}) filter (where not ${recibos.anulado} and not ${recibos.ajuste}), 0)`.mapWith(
						Number
					)
			})
			.from(recibos)
			.innerJoin(contactos, eq(contactos.id, recibos.contacto_id))
			.where(condicion)
			.groupBy(recibos.moneda)
			.orderBy(recibos.moneda)
	]);
	const total = totales.reduce((suma, fila) => suma + fila.cantidad, 0);
	return {
		data: filas.map((fila) => ({ ...fila, codigo: formatearRecibo(fila.numero) })),
		total,
		totales,
		paginas: Math.max(1, Math.ceil(total / limite)),
		pagina
	};
});

export const getRecibo = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [recibo] = await db
		.select({
			id: recibos.id,
			numero: recibos.numero,
			fecha: recibos.fecha,
			moneda: recibos.moneda,
			tipo_cambio: recibos.tipo_cambio,
			total: recibos.total,
			comprobante_externo: recibos.comprobante_externo,
			observaciones: recibos.observaciones,
			anulado: recibos.anulado,
			ajuste: recibos.ajuste,
			motivo_anulacion: recibos.motivo_anulacion,
			created_at: recibos.created_at,
			contacto_id: recibos.contacto_id,
			cliente: contactos.razon_social,
			cuit: contactos.cuit,
			usuario: usuarios.username
		})
		.from(recibos)
		.innerJoin(contactos, eq(contactos.id, recibos.contacto_id))
		.leftJoin(usuarios, eq(usuarios.id, recibos.usuario_id))
		.where(eq(recibos.id, id));
	if (!recibo) error(404, 'Recibo no encontrado');
	const [medios, imputaciones, imputacionesFacturas] = await Promise.all([
		db
			.select({
				id: recibo_medios.id,
				tipo: recibo_medios.tipo,
				importe: recibo_medios.importe,
				detalle: recibo_medios.detalle,
				impuesto: recibo_medios.impuesto,
				certificado: recibo_medios.certificado,
				cuenta: cuentas_fondos.nombre,
				cheque: {
					id: cheques.id,
					banco: cheques.banco,
					numero: cheques.numero,
					fecha_pago: cheques.fecha_pago,
					estado: cheques.estado,
					electronico: cheques.electronico,
					librador: cheques.librador
				}
			})
			.from(recibo_medios)
			.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, recibo_medios.cuenta_id))
			.leftJoin(cheques, eq(cheques.id, recibo_medios.cheque_id))
			.where(eq(recibo_medios.recibo_id, id))
			.orderBy(recibo_medios.id),
		db
			.select({
				id: pagos.id,
				pedido_id: pagos.pedido_id,
				pedido: pedidos.numero_pedido,
				monto: pagos.monto,
				monto_aplicado: pagos.monto_aplicado,
				moneda_pedido: pedidos.moneda
			})
			.from(pagos)
			.innerJoin(pedidos, eq(pedidos.id, pagos.pedido_id))
			.where(eq(pagos.recibo_id, id))
			.orderBy(pagos.id),
		db
			.select({
				id: recibo_imputaciones.id,
				factura_id: facturas.id,
				tipo: facturas.tipo,
				punto_venta: facturas.punto_venta,
				numero: facturas.numero,
				importe: recibo_imputaciones.importe,
				credito: esCreditoVenta
			})
			.from(recibo_imputaciones)
			.innerJoin(facturas, eq(facturas.id, recibo_imputaciones.factura_id))
			.where(eq(recibo_imputaciones.recibo_id, id))
			.orderBy(recibo_imputaciones.id)
	]);
	const facturasImputadas = imputacionesFacturas.map((f) => ({
		...f,
		codigo: formatearFactura(f.tipo as TipoFactura, f.punto_venta, f.numero)
	}));
	const imputado = redondearPrecio(
		imputaciones.reduce((s, i) => s + i.monto, 0) +
			facturasImputadas.reduce((s, f) => s + (f.credito ? -f.importe : f.importe), 0)
	);
	return {
		...recibo,
		codigo: formatearRecibo(recibo.numero),
		medios,
		imputaciones,
		facturas: facturasImputadas,
		imputado,
		disponible: recibo.anulado ? 0 : redondearPrecio(recibo.total - imputado)
	};
});

const CuentasCorrientesSchema = v.object({
	busqueda: texto(80),
	entrega: v.optional(v.picklist(ENTREGAS)),
	antiguedad: v.optional(v.picklist(ANTIGUEDADES))
});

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

export const getPendientesClientes = query(CuentasCorrientesSchema, async (filtros) => {
	await requirePermission('finanzas', 'view');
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
});

export const getCuentasCorrientes = query(CuentasCorrientesSchema, async (filtros) => {
	await requirePermission('finanzas', 'view');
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
});

export const getCuentaCorriente = query(v.number(), async (contactoId) => {
	await requirePermission('finanzas', 'view');
	const [cliente] = await db
		.select({
			id: contactos.id,
			razon_social: contactos.razon_social,
			cuit: contactos.cuit,
			email: contactos.email,
			telefono: contactos.telefono
		})
		.from(contactos)
		.where(eq(contactos.id, contactoId));
	if (!cliente) error(404, 'Cliente no encontrado');
	const [pendientes, recibosCliente, chequesCliente, historial, facturasCliente] =
		await Promise.all([
			pedidosConSaldo(contactoId),
			db
				.select({
					id: recibos.id,
					numero: recibos.numero,
					fecha: recibos.fecha,
					moneda: recibos.moneda,
					total: recibos.total,
					imputado: imputadoRecibo,
					anulado: recibos.anulado,
					ajuste: recibos.ajuste,
					comprobante_externo: recibos.comprobante_externo
				})
				.from(recibos)
				.where(eq(recibos.contacto_id, contactoId))
				.orderBy(desc(recibos.fecha), desc(recibos.numero))
				.limit(100),
			db
				.select({
					id: cheques.id,
					banco: cheques.banco,
					numero: cheques.numero,
					electronico: cheques.electronico,
					fecha_pago: cheques.fecha_pago,
					importe: cheques.importe,
					moneda: cheques.moneda,
					estado: cheques.estado,
					observaciones: cheques.observaciones
				})
				.from(cheques)
				.where(
					and(
						eq(cheques.contacto_id, contactoId),
						inArray(cheques.estado, ['en_cartera', 'depositado', 'rechazado'])
					)
				)
				.orderBy(cheques.fecha_pago),
			db
				.select({
					id: pedidos.id,
					numero: pedidos.numero_pedido,
					fecha: pedidos.fecha_pedido,
					moneda: pedidos.moneda,
					total: pedidos.precio_total,
					pagado: pagadoDelPedido
				})
				.from(pedidos)
				.innerJoin(estados, eq(estados.id, pedidos.estado_id))
				.where(and(eq(pedidos.contacto_id, contactoId), pedidoCobrable))
				.orderBy(desc(pedidos.fecha_pedido))
				.limit(30),
			facturasConSaldo(contactoId)
		]);
	const comprobantes = facturasCliente.map((f) => ({
		...f,
		codigo: formatearFactura(f.tipo as TipoFactura, f.punto_venta, f.numero)
	}));
	return {
		cliente,
		pendientes,
		recibos: recibosCliente.map((r) => ({
			...r,
			codigo: formatearRecibo(r.numero),
			disponible: r.anulado ? 0 : redondearPrecio(r.total - r.imputado)
		})),
		cheques: chequesCliente,
		historial,
		facturas: comprobantes.filter((f) => !f.credito),
		creditos: comprobantes.filter((f) => f.credito)
	};
});

async function refrescarTesoreria(...cuentaIds: number[]) {
	await Promise.all([
		getCuentas().refresh(),
		getUltimosMovimientos().refresh(),
		...[...new Set(cuentaIds)].map((cuenta_id) => getMovimientos({ cuenta_id }).refresh())
	]);
}

const refrescarCheques = () => getResumenCheques().refresh();

async function refrescarCobranza(
	contactoId: number,
	cuentas: number[],
	pedidosAfectados: { id: number }[]
) {
	await Promise.all([
		refrescarTesoreria(...cuentas),
		refrescarCheques(),
		getPedidosConSaldo(contactoId).refresh(),
		getFacturasConSaldo(contactoId).refresh(),
		getCuentaCorriente(contactoId).refresh(),
		...pedidosAfectados.flatMap((pedido) => [
			getPedidoById(pedido.id).refresh(),
			getPagosByPedido(pedido.id).refresh(),
			getHistorialPedido(pedido.id).refresh()
		])
	]);
}
