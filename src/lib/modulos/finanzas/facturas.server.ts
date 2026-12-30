import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import { factura_lineas, facturas, pedidos, lineas_pedido } from '#lib/server/db/schema/index.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import {
	autorizarComprobante,
	consultarComprobante,
	facturacionSimulada,
	ultimoAutorizado,
	type SolicitudArca
} from '#lib/server/integraciones/arca-facturacion.ts';
import { exigirConexionArca } from '#lib/server/integraciones/arca.ts';
import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
import { calcularFactura, fechaArca, fechaDesdeArca, ID_ARCA_ALICUOTA } from './facturas';
import {
	CODIGO_ARCA_FACTURA,
	CONDICION_IVA_ARCA,
	claseFactura,
	formatearFactura,
	letraFactura
} from './tipos';

type Factura = typeof facturas.$inferSelect;

export async function exigirFacturacionPropia() {
	if (!facturacionSimulada()) await exigirConexionArca();
}

export type ResultadoAutorizacion = {
	estado: Factura['estado'];
	numero: number | null;
	mensaje: string | null;
};

async function solicitudDe(tx: Tx, factura: Factura): Promise<SolicitudArca> {
	const lineas = await tx
		.select({
			cantidad: factura_lineas.cantidad,
			precio_unitario: factura_lineas.precio_unitario,
			alicuota: factura_lineas.alicuota
		})
		.from(factura_lineas)
		.where(eq(factura_lineas.factura_id, factura.id));
	const totales = calcularFactura(lineas, factura.precios_con_iva);
	if (Math.abs(totales.total - factura.total) > 0.009) {
		error(400, 'Los importes de la factura no coinciden con sus líneas');
	}

	let asociado: SolicitudArca['asociado'];
	if (factura.factura_asociada_id) {
		const [original] = await tx
			.select()
			.from(facturas)
			.where(eq(facturas.id, factura.factura_asociada_id));
		const empresa = await obtenerEmpresa();
		if (!original?.numero || !empresa?.cuit) error(400, 'La factura asociada no tiene número');
		asociado = {
			tipo: CODIGO_ARCA_FACTURA[original.tipo],
			puntoVenta: original.punto_venta,
			numero: original.numero,
			cuit: empresa.cuit.replace(/\D/g, ''),
			fecha: fechaArca(original.fecha)
		};
	}

	const fecha = fechaArca(factura.fecha);
	return {
		puntoVenta: factura.punto_venta,
		tipo: CODIGO_ARCA_FACTURA[factura.tipo],
		concepto: factura.concepto,
		documentoTipo: factura.receptor_documento_tipo,
		documento: Number(factura.receptor_documento.replace(/\D/g, '')) || 0,
		fecha,
		servicioDesde: factura.fecha_servicio_desde ? fechaArca(factura.fecha_servicio_desde) : fecha,
		servicioHasta: factura.fecha_servicio_hasta ? fechaArca(factura.fecha_servicio_hasta) : fecha,
		vencimientoPago: factura.fecha_vencimiento_pago
			? fechaArca(factura.fecha_vencimiento_pago)
			: fecha,
		neto: totales.neto_gravado,
		iva: totales.iva,
		noGravado: totales.no_gravado,
		exento: totales.exento,
		total: totales.total,
		condicionIvaReceptor: CONDICION_IVA_ARCA[factura.receptor_condicion_iva],
		alicuotas: totales.alicuotas.map((a) => ({
			id: ID_ARCA_ALICUOTA[a.alicuota]!,
			base: a.base,
			importe: a.iva
		})),
		asociado
	};
}

async function consultarNumero(s: SolicitudArca, numero: number) {
	const info = await consultarComprobante(s.puntoVenta, s.tipo, numero);
	if (!info?.codAutorizacion || info.resultado !== 'A') {
		throw new Error(`no devolvió los datos del comprobante ${numero}`);
	}
	const coincide =
		Number(info.docNro ?? 0) === s.documento &&
		Math.abs(Number(info.impTotal ?? 0) - s.total) < 0.01 &&
		info.cbteFch === s.fecha;
	return coincide ? { cae: info.codAutorizacion, vencimiento: info.fchVto ?? null } : null;
}

const yaAutorizada = (s: SolicitudArca, numero: number) =>
	consultarNumero(s, numero).catch(() => null);

export async function acreditableDe(
	ejecutor: Tx | typeof db,
	asociada: Pick<Factura, 'id' | 'total'>,
	notaId?: number
) {
	const [{ acreditado }] = await ejecutor
		.select({ acreditado: sql<number>`coalesce(sum(${facturas.total}), 0)`.mapWith(Number) })
		.from(facturas)
		.where(
			and(
				eq(facturas.factura_asociada_id, asociada.id),
				inArray(facturas.tipo, ['NCA', 'NCB']),
				or(
					eq(facturas.estado, 'autorizada'),
					and(eq(facturas.estado, 'pendiente'), isNotNull(facturas.numero_intentado))
				),
				notaId ? ne(facturas.id, notaId) : undefined
			)
		);
	return redondearPrecio(asociada.total - acreditado);
}

export function exigirAcreditable(total: number, disponible: number) {
	if (total > disponible + 0.009) {
		error(
			400,
			`La nota de crédito supera lo que queda de la factura (${formatearMoneda(disponible, 'ARS')}), contando las notas sin confirmar en ARCA`
		);
	}
}

async function validarCredito(tx: Tx, nota: Factura) {
	if (claseFactura(nota.tipo) !== 'credito' || !nota.factura_asociada_id) return;
	await tx.execute(
		sql`select pg_advisory_xact_lock(hashtext(${`credito:${nota.factura_asociada_id}`}))`
	);
	const [asociada] = await tx
		.select({ id: facturas.id, total: facturas.total })
		.from(facturas)
		.where(eq(facturas.id, nota.factura_asociada_id));
	exigirAcreditable(nota.total, await acreditableDe(tx, asociada, nota.id));
}

async function bloquearConAsociada(tx: Tx, { id, factura_asociada_id }: Factura) {
	const filas = await tx
		.select({ id: facturas.id })
		.from(facturas)
		.where(inArray(facturas.id, factura_asociada_id ? [factura_asociada_id, id] : [id]))
		.orderBy(facturas.id)
		.for('update');
	if (!filas.some((fila) => fila.id === id)) error(404, 'Factura no encontrada');
}

async function marcarAutorizada(
	tx: Tx,
	factura: Factura,
	numero: number,
	autorizacion: { cae: string; vencimiento: string | null; mensaje: string | null },
	usuarioId: number,
	simulada: boolean
) {
	const [actual] = await tx
		.update(facturas)
		.set({
			estado: 'autorizada',
			numero,
			cae: autorizacion.cae,
			cae_vencimiento: autorizacion.vencimiento ? fechaDesdeArca(autorizacion.vencimiento) : null,
			mensaje_arca: autorizacion.mensaje,
			simulada
		})
		.where(eq(facturas.id, factura.id))
		.returning({ pedido_id: facturas.pedido_id });
	if (!actual) error(404, 'Factura no encontrada');
	if (actual.pedido_id && claseFactura(factura.tipo) === 'factura') {
		const referencia = `${letraFactura(factura.tipo) === 'B' ? 'B' : ''}${String(factura.punto_venta).padStart(4, '0')}-${String(numero).padStart(8, '0')}`;
		await tx
			.update(pedidos)
			.set({
				factura: sql`case when coalesce(${pedidos.factura}, '') = '' then ${referencia} else ${pedidos.factura} || ', ' || ${referencia} end`
			})
			.where(eq(pedidos.id, actual.pedido_id));
		await registrarAuditoria(tx, {
			entidad: 'pedido',
			entidadId: actual.pedido_id,
			usuarioId,
			accion: 'factura',
			detalle: `${formatearFactura(factura.tipo, factura.punto_venta, numero)}${simulada ? ' (simulada)' : ''}`
		});
	}
	return { estado: 'autorizada' as const, numero, mensaje: autorizacion.mensaje };
}

async function numeroOcupado(tx: Tx, factura: Factura, numero: number) {
	const [ocupado] = await tx
		.select({ id: facturas.id })
		.from(facturas)
		.where(
			and(
				eq(facturas.punto_venta, factura.punto_venta),
				eq(facturas.tipo, factura.tipo),
				eq(facturas.numero, numero)
			)
		);
	return Boolean(ocupado);
}

async function intentadoPorOtra(tx: Tx, factura: Factura, numero: number) {
	const [otra] = await tx
		.select({ id: facturas.id })
		.from(facturas)
		.where(
			and(
				eq(facturas.punto_venta, factura.punto_venta),
				eq(facturas.tipo, factura.tipo),
				eq(facturas.numero_intentado, numero),
				isNull(facturas.numero),
				ne(facturas.id, factura.id)
			)
		);
	return Boolean(otra);
}

const textoError = (causa: unknown) => (causa instanceof Error ? causa.message : String(causa));

async function bloquearSerie(tx: Tx, id: number) {
	const [serie] = await tx
		.select({ punto_venta: facturas.punto_venta, tipo: facturas.tipo })
		.from(facturas)
		.where(eq(facturas.id, id));
	if (!serie) error(404, 'Factura no encontrada');
	await tx.execute(
		sql`select pg_advisory_xact_lock(hashtext(${`factura:${serie.punto_venta}:${serie.tipo}`}))`
	);
}

async function autorizacionPerdida(tx: Tx, factura: Factura, intentado: number) {
	if (await numeroOcupado(tx, factura, intentado)) return null;
	const sinConfirmar = (motivo: string): never =>
		error(
			400,
			`ARCA puede haber aprobado el número ${intentado} y no se pudo verificar (${motivo}). No se descartó: probá de nuevo en unos minutos.`
		);
	if (facturacionSimulada()) sinConfirmar('la facturación está simulada');
	const solicitud = await solicitudDe(tx, factura);
	try {
		if ((await ultimoAutorizado(factura.punto_venta, solicitud.tipo)) < intentado) return null;
		return await consultarNumero(solicitud, intentado);
	} catch (causa) {
		return sinConfirmar(textoError(causa));
	}
}

export async function eliminarSinCae(id: number, usuarioId: number) {
	await exigirFacturacionPropia();
	return db.transaction(async (tx) => {
		await bloquearSerie(tx, id);
		const [factura] = await tx.select().from(facturas).where(eq(facturas.id, id)).for('update');
		if (!factura) error(404, 'Factura no encontrada');
		if (factura.estado === 'autorizada') {
			error(400, 'Una factura autorizada no se borra: se anula con una nota de crédito');
		}
		const { pedido_id, factura_asociada_id, numero_intentado: intentado } = factura;
		if (factura.estado === 'pendiente' && intentado !== null) {
			const previa = await autorizacionPerdida(tx, factura, intentado);
			if (previa) {
				await marcarAutorizada(
					tx,
					factura,
					intentado,
					{ ...previa, mensaje: null },
					usuarioId,
					false
				);
				return { descartada: false, numero: intentado, pedido_id, factura_asociada_id };
			}
		}
		await tx.delete(facturas).where(eq(facturas.id, id));
		return { descartada: true, numero: null, pedido_id, factura_asociada_id };
	});
}

export async function autorizarFactura(
	id: number,
	usuarioId: number
): Promise<ResultadoAutorizacion> {
	await exigirFacturacionPropia();
	const simulada = facturacionSimulada();
	return db.transaction(async (tx) => {
		await bloquearSerie(tx, id);
		const [factura] = await tx.select().from(facturas).where(eq(facturas.id, id));
		if (!factura) error(404, 'Factura no encontrada');
		if (factura.estado === 'autorizada') {
			return { estado: factura.estado, numero: factura.numero, mensaje: factura.mensaje_arca };
		}
		const solicitud = await solicitudDe(tx, factura);

		if (simulada) {
			await validarCredito(tx, factura);
			await bloquearConAsociada(tx, factura);
			const [{ ultimo }] = await tx
				.select({ ultimo: sql<number>`coalesce(max(${facturas.numero}), 0)`.mapWith(Number) })
				.from(facturas)
				.where(
					and(
						eq(facturas.punto_venta, factura.punto_venta),
						eq(facturas.tipo, factura.tipo),
						isNotNull(facturas.numero)
					)
				);
			const vencimiento = new Date(factura.fecha.getTime() + 10 * 86_400_000);
			return marcarAutorizada(
				tx,
				factura,
				ultimo + 1,
				{
					cae: `7${String(Date.now()).slice(-13)}`,
					vencimiento: fechaArca(vencimiento),
					mensaje: 'Factura simulada: no se envió a ARCA'
				},
				usuarioId,
				true
			);
		}

		let ultimo: number;
		try {
			ultimo = await ultimoAutorizado(factura.punto_venta, solicitud.tipo);
		} catch (causa) {
			const mensaje = `ARCA no respondió: ${textoError(causa)}`;
			await tx.update(facturas).set({ mensaje_arca: mensaje }).where(eq(facturas.id, id));
			return { estado: factura.estado, numero: null, mensaje };
		}

		const intentado = factura.numero_intentado;
		if (intentado !== null) {
			if (ultimo >= intentado && !(await numeroOcupado(tx, factura, intentado))) {
				let previa: Awaited<ReturnType<typeof consultarNumero>>;
				try {
					previa = await consultarNumero(solicitud, intentado);
				} catch (causa) {
					const mensaje = `No se pudo confirmar con ARCA el número ${intentado}: ${textoError(causa)}`;
					await tx.update(facturas).set({ mensaje_arca: mensaje }).where(eq(facturas.id, id));
					return { estado: factura.estado, numero: null, mensaje };
				}
				if (previa)
					return marcarAutorizada(
						tx,
						factura,
						intentado,
						{ ...previa, mensaje: null },
						usuarioId,
						false
					);
			}
		} else if (
			ultimo > 0 &&
			!(await numeroOcupado(tx, factura, ultimo)) &&
			!(await intentadoPorOtra(tx, factura, ultimo))
		) {
			const previa = await yaAutorizada(solicitud, ultimo);
			if (previa)
				return marcarAutorizada(
					tx,
					factura,
					ultimo,
					{ ...previa, mensaje: null },
					usuarioId,
					false
				);
		}

		const numero = ultimo + 1;
		if (await numeroOcupado(tx, factura, numero)) {
			error(409, `El número ${numero} ya figura en el sistema. Revisá el punto de venta en ARCA.`);
		}
		await validarCredito(tx, factura);
		await db
			.update(facturas)
			.set({ numero_intentado: numero, estado: 'pendiente' })
			.where(eq(facturas.id, id));
		await bloquearConAsociada(tx, factura);

		try {
			const respuesta = await autorizarComprobante(numero, solicitud);
			if (respuesta.aprobado && respuesta.cae) {
				return marcarAutorizada(
					tx,
					factura,
					numero,
					{ cae: respuesta.cae, vencimiento: respuesta.vencimiento, mensaje: respuesta.mensaje },
					usuarioId,
					false
				);
			}
			await tx
				.update(facturas)
				.set({ estado: 'rechazada', mensaje_arca: respuesta.mensaje })
				.where(eq(facturas.id, id));
			return { estado: 'rechazada', numero: null, mensaje: respuesta.mensaje };
		} catch (causa) {
			const previa = await yaAutorizada(solicitud, numero);
			if (previa)
				return marcarAutorizada(
					tx,
					factura,
					numero,
					{ ...previa, mensaje: null },
					usuarioId,
					false
				);
			const mensaje = `No se pudo confirmar con ARCA: ${textoError(causa)}`;
			await tx
				.update(facturas)
				.set({ estado: 'pendiente', mensaje_arca: mensaje })
				.where(eq(facturas.id, id));
			return { estado: 'pendiente', numero: null, mensaje };
		}
	});
}

export async function referenciasDeFacturaTx(
	tx: Tx,
	datos: {
		contacto_id: number;
		pedido_id: number | null;
		pedidoAsociado: number | null;
		lineas: { linea_pedido_id?: number | null }[];
	}
) {
	let pedidoId = datos.pedido_id;
	if (pedidoId !== null) {
		const [pedido] = await tx
			.select({ contacto_id: pedidos.contacto_id })
			.from(pedidos)
			.where(eq(pedidos.id, pedidoId));
		if (!pedido) error(404, 'Pedido no encontrado');
		const deOtroCliente = pedido.contacto_id !== null && pedido.contacto_id !== datos.contacto_id;
		if (deOtroCliente && pedidoId !== datos.pedidoAsociado) pedidoId = null;
	}
	const propias = new Set(
		pedidoId === null
			? []
			: (
					await tx
						.select({ id: lineas_pedido.id })
						.from(lineas_pedido)
						.where(eq(lineas_pedido.pedido_id, pedidoId))
				).map((linea) => linea.id)
	);
	return {
		pedido_id: pedidoId,
		lineas: datos.lineas.map(({ linea_pedido_id }) =>
			linea_pedido_id && propias.has(linea_pedido_id) ? linea_pedido_id : null
		)
	};
}
