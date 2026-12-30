import { direction } from '#lib/server/listados.ts';
import { listarFacturas } from './facturas-listado.server';
import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import {
	contactos,
	empresas,
	factura_lineas,
	facturas,
	lineas_pedido,
	pedidos,
	productos,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { conexionArca } from '#lib/server/integraciones/arca.ts';
import { facturacionSimulada } from '#lib/server/integraciones/arca-facturacion.ts';
import { dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import { getHistorialPedido, getPedidoById } from '#lib/modulos/pedidos/pedidos.remote.ts';
import { esCuitValido, formatearCuit } from '#lib/utils/cuit.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { calcularFactura, urlQrArca } from './facturas';
import {
	acreditableDe,
	autorizarFactura,
	eliminarSinCae,
	exigirAcreditable,
	exigirFacturacionPropia,
	referenciasDeFacturaTx
} from './facturas.server';
import { desvincularPedido, pedidosVinculables, vincularPedido } from './facturas-vinculo.server';
import { elegirPuntoVenta, puntosDeVenta, sugerirPuntoVenta } from './puntos-venta.server';
import { ref } from './sql.server';
import {
	ALICUOTAS,
	CODIGO_ARCA_FACTURA,
	CONDICIONES_IVA,
	CONDICIONES_VENTA,
	DOCUMENTOS_RECEPTOR,
	claseFactura,
	formatearFactura,
	letraFactura,
	letraParaCliente,
	tipoFactura,
	type CondicionIva
} from './tipos';
import { CLASES_FACTURA, ORDEN_FACTURAS } from './tipos';

const texto = (maximo = 200) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(maximo)), '');
const fechaTexto = v.pipe(v.string(), v.isoDate('Ingresá una fecha válida'));

const signo = sql`case when ${facturas.tipo} in ('NCA', 'NCB') then -1 else 1 end`;

function domicilioDe(c: {
	calle: string | null;
	numero: string | null;
	piso: string | null;
	departamento: string | null;
	ciudad: string | null;
	provincia: string | null;
	codigo_postal: string | null;
}) {
	const calle = [c.calle, c.numero].filter((p) => p?.trim()).join(' ');
	return (
		[
			calle,
			c.piso && `piso ${c.piso}`,
			c.departamento && `depto. ${c.departamento}`,
			c.ciudad,
			c.provincia,
			c.codigo_postal && `(${c.codigo_postal})`
		]
			.filter((p) => p?.toString().trim())
			.join(', ') || null
	);
}

function condicionSugerida(c: { condicion_iva: CondicionIva | null; cuit: string | null }) {
	if (c.condicion_iva) return c.condicion_iva;
	return c.cuit && esCuitValido(c.cuit) ? 'responsable_inscripto' : 'consumidor_final';
}

async function clienteFiscal(contactoId: number) {
	const [cliente] = await db
		.select({
			id: contactos.id,
			razon_social: contactos.razon_social,
			cuit: contactos.cuit,
			dni: contactos.dni,
			condicion_iva: contactos.condicion_iva,
			calle: contactos.calle,
			numero: contactos.numero,
			piso: contactos.piso,
			departamento: contactos.departamento,
			ciudad: contactos.ciudad,
			provincia: contactos.provincia,
			codigo_postal: contactos.codigo_postal
		})
		.from(contactos)
		.where(eq(contactos.id, contactoId));
	if (!cliente) error(404, 'Cliente no encontrado');
	const condicion = condicionSugerida(cliente);
	const cuit = cliente.cuit?.replace(/\D/g, '') ?? '';
	const dni = cliente.dni?.replace(/\D/g, '') ?? '';
	return {
		id: cliente.id,
		razon_social: cliente.razon_social,
		cuit: cliente.cuit,
		condicion_iva: condicion,
		condicion_guardada: cliente.condicion_iva,
		documento_tipo: cuit
			? DOCUMENTOS_RECEPTOR.CUIT
			: dni
				? DOCUMENTOS_RECEPTOR.DNI
				: DOCUMENTOS_RECEPTOR.SIN_IDENTIFICAR,
		documento: cuit || dni || '0',
		domicilio: domicilioDe(cliente)
	};
}

async function facturadoDelPedido(pedidoId: number) {
	const [fila] = await db
		.select({
			total: sql<number>`coalesce(sum(${facturas.total} * ${signo}), 0)`.mapWith(Number)
		})
		.from(facturas)
		.where(and(eq(facturas.pedido_id, pedidoId), eq(facturas.estado, 'autorizada')));
	return fila?.total ?? 0;
}

export const getConfigFacturacion = query(async () => {
	await requirePermission('finanzas', 'view');
	const [empresa, conexion] = await Promise.all([obtenerEmpresa(), conexionArca()]);
	const puntos = await puntosDeVenta(db, empresa?.punto_venta_fe);
	return {
		puntos,
		por_sede: puntos.some(({ sede_id }) => sede_id !== null),
		razon_social: empresa?.razon_social ?? '',
		cuit: empresa?.cuit ?? null,
		direccion: empresa?.direccion ?? null,
		punto_venta: empresa?.punto_venta_fe ?? null,
		ingresos_brutos: empresa?.ingresos_brutos ?? null,
		inicio_actividades: empresa?.inicio_actividades ?? null,
		conectada: conexion.estado === 'lista',
		vence: conexion.estado === 'lista' ? conexion.vence : null,
		simulada: facturacionSimulada()
	};
});

const ConfigSchema = v.object({
	punto_venta: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(99998))),
	ingresos_brutos: texto(30),
	inicio_actividades: v.optional(fechaTexto)
});

export const guardarConfigFacturacion = command(ConfigSchema, async (data) => {
	await requirePermission('finanzas', 'edit');
	const empresa = await obtenerEmpresa();
	if (!empresa) error(404, 'Empresa no encontrada');
	await db
		.update(empresas)
		.set({
			punto_venta_fe: data.punto_venta,
			ingresos_brutos: data.ingresos_brutos || null,
			inicio_actividades: data.inicio_actividades ? fechaDesdeInput(data.inicio_actividades) : null
		})
		.where(eq(empresas.id, empresa.id));
	await getConfigFacturacion().refresh();
});

const FacturasSchema = v.object({
	busqueda: v.optional(v.string(), ''),
	clase: v.optional(v.picklist(CLASES_FACTURA), 'todas'),
	fecha: v.optional(v.string()),
	contacto_id: v.optional(v.number()),
	puntos: v.optional(v.array(v.number())),
	sort: v.optional(v.picklist(ORDEN_FACTURAS)),
	direction,
	pagina: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 1)
});

export const getFacturas = query(FacturasSchema, async (filtros) => {
	await requirePermission('finanzas', 'view');
	return listarFacturas(filtros);
});

export const getFactura = query(v.number(), async (id) => {
	await requirePermission('finanzas', 'view');
	const [factura] = await db
		.select({
			factura: facturas,
			pedido: pedidos.numero_pedido,
			usuario: usuarios.username
		})
		.from(facturas)
		.leftJoin(pedidos, eq(pedidos.id, facturas.pedido_id))
		.leftJoin(usuarios, eq(usuarios.id, facturas.usuario_id))
		.where(eq(facturas.id, id));
	if (!factura) error(404, 'Factura no encontrada');
	const f = factura.factura;
	const [lineas, asociada, notas, empresa] = await Promise.all([
		db
			.select()
			.from(factura_lineas)
			.where(eq(factura_lineas.factura_id, id))
			.orderBy(asc(factura_lineas.orden)),
		f.factura_asociada_id
			? db
					.select({
						id: facturas.id,
						tipo: facturas.tipo,
						punto_venta: facturas.punto_venta,
						numero: facturas.numero,
						total: facturas.total
					})
					.from(facturas)
					.where(eq(facturas.id, f.factura_asociada_id))
					.then(([fila]) => fila ?? null)
			: null,
		db
			.select({
				id: facturas.id,
				tipo: facturas.tipo,
				punto_venta: facturas.punto_venta,
				numero: facturas.numero,
				fecha: facturas.fecha,
				total: facturas.total,
				estado: facturas.estado
			})
			.from(facturas)
			.where(eq(facturas.factura_asociada_id, id))
			.orderBy(asc(facturas.fecha)),
		obtenerEmpresa()
	]);
	const totales = calcularFactura(lineas, f.precios_con_iva);
	const acreditado = redondearPrecio(
		notas
			.filter((n) => n.estado === 'autorizada' && claseFactura(n.tipo) === 'credito')
			.reduce((s, n) => s + n.total, 0)
	);
	return {
		...f,
		codigo: formatearFactura(f.tipo, f.punto_venta, f.numero),
		letra: letraFactura(f.tipo),
		clase: claseFactura(f.tipo),
		pedido: factura.pedido,
		usuario: factura.usuario,
		documento_formateado:
			f.receptor_documento.length === 11
				? formatearCuit(f.receptor_documento)
				: f.receptor_documento,
		lineas: lineas.map((l, i) => ({ ...l, ...totales.lineas[i] })),
		alicuotas: totales.alicuotas,
		asociada: asociada && {
			...asociada,
			codigo: formatearFactura(asociada.tipo, asociada.punto_venta, asociada.numero)
		},
		notas: notas.map((n) => ({ ...n, codigo: formatearFactura(n.tipo, n.punto_venta, n.numero) })),
		acreditable: redondearPrecio(f.total - acreditado),
		qr:
			f.estado === 'autorizada' && f.numero && f.cae && empresa?.cuit
				? urlQrArca({
						fecha: f.fecha,
						cuit: empresa.cuit,
						puntoVenta: f.punto_venta,
						tipoArca: CODIGO_ARCA_FACTURA[f.tipo],
						numero: f.numero,
						total: f.total,
						documentoTipo: f.receptor_documento_tipo,
						documento: f.receptor_documento,
						cae: f.cae
					})
				: null
	};
});

export const getFacturasDePedido = query(v.number(), async (pedidoId) => {
	await requirePermission('finanzas', 'view');
	const filas = await db
		.select({
			id: facturas.id,
			tipo: facturas.tipo,
			punto_venta: facturas.punto_venta,
			numero: facturas.numero,
			fecha: facturas.fecha,
			total: facturas.total,
			estado: facturas.estado,
			simulada: facturas.simulada
		})
		.from(facturas)
		.where(eq(facturas.pedido_id, pedidoId))
		.orderBy(asc(facturas.fecha), asc(facturas.id));
	return filas.map((f) => ({ ...f, codigo: formatearFactura(f.tipo, f.punto_venta, f.numero) }));
});

const BorradorSchema = v.object({
	pedido_id: v.optional(v.number()),
	contacto_id: v.optional(v.number()),
	asociada_id: v.optional(v.number()),
	copiar_id: v.optional(v.number())
});

export const getBorradorFactura = query(BorradorSchema, async (origen) => {
	await requirePermission('finanzas', 'view');

	if (origen.copiar_id || origen.asociada_id) {
		const id = (origen.copiar_id ?? origen.asociada_id)!;
		const [base] = await db.select().from(facturas).where(eq(facturas.id, id));
		if (!base) error(404, 'Factura no encontrada');
		const lineas = await db
			.select()
			.from(factura_lineas)
			.where(eq(factura_lineas.factura_id, id))
			.orderBy(asc(factura_lineas.orden));
		const cliente = await clienteFiscal(base.contacto_id);
		return {
			cliente: {
				...cliente,
				razon_social: base.receptor_razon_social,
				condicion_iva: base.receptor_condicion_iva,
				documento_tipo: base.receptor_documento_tipo,
				documento: base.receptor_documento,
				domicilio: base.receptor_domicilio
			},
			pedido: null as null | {
				id: number;
				numero: string;
				total: number;
				moneda: 'USD' | 'ARS';
				facturado: number;
			},
			pedido_id: base.pedido_id,
			asociada: origen.asociada_id
				? {
						id: base.id,
						codigo: formatearFactura(base.tipo, base.punto_venta, base.numero),
						letra: letraFactura(base.tipo),
						total: base.total
					}
				: null,
			concepto: base.concepto,
			condicion_venta: base.condicion_venta,
			precios_con_iva: base.precios_con_iva,
			cotizacion_usd: base.cotizacion_usd,
			observaciones: origen.copiar_id ? (base.observaciones ?? '') : '',
			moneda_origen: 'ARS' as const,
			lineas: lineas.map((l) => ({
				descripcion: l.descripcion,
				cantidad: l.cantidad,
				precio_unitario: l.precio_unitario,
				precio_origen: l.precio_unitario,
				alicuota: l.alicuota,
				linea_pedido_id: l.linea_pedido_id
			}))
		};
	}

	if (origen.pedido_id) {
		const [pedido] = await db
			.select({
				id: pedidos.id,
				numero: pedidos.numero_pedido,
				contacto_id: pedidos.contacto_id,
				moneda: pedidos.moneda,
				tipo_cambio: pedidos.tipo_cambio,
				precio_total: pedidos.precio_total
			})
			.from(pedidos)
			.where(eq(pedidos.id, origen.pedido_id));
		if (!pedido) error(404, 'Pedido no encontrado');
		const [lineas, cliente, facturado, dolar] = await Promise.all([
			db
				.select({
					id: lineas_pedido.id,
					descripcion: sql<string>`coalesce(nullif(${lineas_pedido.descripcion_personalizada}, ''), ${productos.nombre}, 'Trabajo')`,
					cantidad: lineas_pedido.cantidad,
					precio_unitario: lineas_pedido.precio_unitario
				})
				.from(lineas_pedido)
				.leftJoin(productos, eq(productos.id, lineas_pedido.producto_id))
				.where(eq(lineas_pedido.pedido_id, pedido.id))
				.orderBy(asc(lineas_pedido.orden_linea), asc(lineas_pedido.id)),
			clienteFiscal(pedido.contacto_id),
			facturadoDelPedido(pedido.id),
			pedido.moneda === 'USD' ? dolarBNA() : null
		]);
		const cambio = pedido.moneda === 'USD' ? (dolar?.venta ?? null) : null;
		const aPesos = (valor: number) =>
			pedido.moneda === 'USD' ? (cambio ? redondearPrecio(valor * cambio) : 0) : valor;
		return {
			cliente,
			pedido: {
				id: pedido.id,
				numero: pedido.numero,
				total: pedido.precio_total ?? 0,
				moneda: pedido.moneda,
				facturado
			},
			pedido_id: pedido.id,
			asociada: null,
			concepto: 3,
			condicion_venta: 'cuenta_corriente' as const,
			precios_con_iva: false,
			cotizacion_usd: cambio,
			observaciones: `Pedido ${pedido.numero}`,
			moneda_origen: pedido.moneda,
			lineas: lineas.map((l) => ({
				descripcion: l.descripcion,
				cantidad: l.cantidad,
				precio_unitario: aPesos(l.precio_unitario),
				precio_origen: l.precio_unitario,
				alicuota: '21' as const,
				linea_pedido_id: l.id
			}))
		};
	}

	if (!origen.contacto_id) return null;
	return {
		cliente: await clienteFiscal(origen.contacto_id),
		pedido: null,
		pedido_id: null,
		asociada: null,
		concepto: 3,
		condicion_venta: 'cuenta_corriente' as const,
		precios_con_iva: true,
		cotizacion_usd: null,
		observaciones: '',
		moneda_origen: 'ARS' as const,
		lineas: []
	};
});

export const getClienteFiscal = query(v.number(), async (contactoId) => {
	await requirePermission('finanzas', 'view');
	return clienteFiscal(contactoId);
});

export const getPuntoVentaSugerido = query(
	v.object({
		contacto_id: v.optional(v.number()),
		factura_id: v.optional(v.number())
	}),
	async (origen) => {
		const user = await requirePermission('finanzas', 'view');
		const empresa = await obtenerEmpresa();
		return sugerirPuntoVenta(db, await puntosDeVenta(db, empresa?.punto_venta_fe), {
			...origen,
			empleado_id: user.empleado_id
		});
	}
);

const LineaSchema = v.object({
	descripcion: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Cada línea necesita una descripción'),
		v.maxLength(500)
	),
	cantidad: v.pipe(v.number(), v.gtValue(0, 'La cantidad debe ser mayor a cero')),
	precio_unitario: v.pipe(v.number(), v.minValue(0, 'El precio no puede ser negativo')),
	alicuota: v.picklist(ALICUOTAS),
	linea_pedido_id: v.optional(v.nullable(v.number()))
});

const EmitirSchema = v.object({
	clase: v.picklist(['factura', 'credito', 'debito']),
	punto_venta: v.optional(v.nullable(v.number())),
	contacto_id: v.number('Elegí el cliente'),
	pedido_id: v.optional(v.nullable(v.number())),
	factura_asociada_id: v.optional(v.nullable(v.number())),
	razon_social: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Indicá la razón social'),
		v.maxLength(200)
	),
	condicion_iva: v.picklist(CONDICIONES_IVA),
	documento_tipo: v.picklist([
		DOCUMENTOS_RECEPTOR.CUIT,
		DOCUMENTOS_RECEPTOR.DNI,
		DOCUMENTOS_RECEPTOR.SIN_IDENTIFICAR
	]),
	documento: v.pipe(v.string(), v.trim(), v.maxLength(13)),
	domicilio: texto(300),
	fecha: fechaTexto,
	concepto: v.picklist([1, 2, 3]),
	servicio_desde: v.optional(fechaTexto),
	servicio_hasta: v.optional(fechaTexto),
	vencimiento_pago: v.optional(fechaTexto),
	condicion_venta: v.picklist(CONDICIONES_VENTA),
	precios_con_iva: v.boolean(),
	cotizacion_usd: v.optional(v.nullable(v.pipe(v.number(), v.gtValue(0)))),
	observaciones: texto(500),
	lineas: v.pipe(v.array(LineaSchema), v.minLength(1, 'Agregá al menos una línea'))
});

export const emitirFactura = command(EmitirSchema, async (data) => {
	const user = await requirePermission('finanzas', 'create');
	await exigirFacturacionPropia();
	const empresa = await obtenerEmpresa();
	const puntoVenta = elegirPuntoVenta(
		await puntosDeVenta(db, empresa?.punto_venta_fe),
		data.punto_venta
	);

	const documento = data.documento.replace(/\D/g, '');
	let letra = letraParaCliente(data.condicion_iva);
	let asociada: typeof facturas.$inferSelect | undefined;
	if (data.clase !== 'factura') {
		if (!data.factura_asociada_id) error(400, 'Elegí la factura que se corrige');
		[asociada] = await db.select().from(facturas).where(eq(facturas.id, data.factura_asociada_id));
		if (!asociada || asociada.estado !== 'autorizada') {
			error(400, 'La factura asociada no está autorizada');
		}
		if (asociada.contacto_id !== data.contacto_id) error(400, 'La factura es de otro cliente');
		letra = letraFactura(asociada.tipo);
	}
	if (data.documento_tipo === DOCUMENTOS_RECEPTOR.CUIT && !esCuitValido(documento)) {
		error(400, 'El CUIT del cliente no es válido');
	}
	if (letra === 'A' && data.documento_tipo !== DOCUMENTOS_RECEPTOR.CUIT) {
		error(400, 'Para emitir factura A el cliente necesita CUIT');
	}
	if (data.documento_tipo !== DOCUMENTOS_RECEPTOR.SIN_IDENTIFICAR && !documento) {
		error(400, 'Indicá el documento del cliente');
	}

	const totales = calcularFactura(data.lineas, data.precios_con_iva);
	if (totales.total <= 0) error(400, 'El total debe ser mayor a cero');
	if (asociada && data.clase === 'credito') {
		exigirAcreditable(totales.total, await acreditableDe(db, asociada));
	}

	const fecha = fechaDesdeInput(data.fecha);
	const tipo = tipoFactura(data.clase, letra);
	const { id, pedidoId } = await db.transaction(async (tx) => {
		const [cliente] = await tx
			.select({ id: contactos.id })
			.from(contactos)
			.where(eq(contactos.id, data.contacto_id));
		if (!cliente) error(404, 'Cliente no encontrado');
		const referencias = await referenciasDeFacturaTx(tx, {
			contacto_id: data.contacto_id,
			pedido_id: data.pedido_id ?? asociada?.pedido_id ?? null,
			pedidoAsociado: asociada?.pedido_id ?? null,
			lineas: data.lineas
		});
		await tx
			.update(contactos)
			.set({ condicion_iva: data.condicion_iva })
			.where(eq(contactos.id, data.contacto_id));
		const [factura] = await tx
			.insert(facturas)
			.values({
				tipo,
				punto_venta: puntoVenta,
				fecha,
				concepto: data.concepto,
				fecha_servicio_desde: data.servicio_desde ? fechaDesdeInput(data.servicio_desde) : null,
				fecha_servicio_hasta: data.servicio_hasta ? fechaDesdeInput(data.servicio_hasta) : null,
				fecha_vencimiento_pago: data.vencimiento_pago
					? fechaDesdeInput(data.vencimiento_pago)
					: null,
				contacto_id: data.contacto_id,
				pedido_id: referencias.pedido_id,
				factura_asociada_id: asociada?.id ?? null,
				receptor_razon_social: data.razon_social,
				receptor_documento_tipo: data.documento_tipo,
				receptor_documento:
					data.documento_tipo === DOCUMENTOS_RECEPTOR.SIN_IDENTIFICAR ? '0' : documento,
				receptor_condicion_iva: data.condicion_iva,
				receptor_domicilio: data.domicilio || null,
				condicion_venta: data.condicion_venta,
				precios_con_iva: data.precios_con_iva,
				cotizacion_usd: data.cotizacion_usd ?? null,
				neto_gravado: totales.neto_gravado,
				iva: totales.iva,
				no_gravado: totales.no_gravado,
				exento: totales.exento,
				total: totales.total,
				observaciones: data.observaciones || null,
				usuario_id: user.id
			})
			.returning({ id: facturas.id });
		await tx.insert(factura_lineas).values(
			data.lineas.map((linea, i) => ({
				factura_id: factura.id,
				orden: i + 1,
				descripcion: linea.descripcion,
				cantidad: linea.cantidad,
				precio_unitario: linea.precio_unitario,
				alicuota: linea.alicuota,
				importe: totales.lineas[i].importe,
				linea_pedido_id: referencias.lineas[i]
			}))
		);
		return { id: factura.id, pedidoId: referencias.pedido_id };
	});

	const resultado = await autorizarFactura(id, user.id);
	await refrescar(id, pedidoId, asociada?.id);
	return { id, ...resultado };
});

export const reintentarFactura = command(v.number(), async (id) => {
	const user = await requirePermission('finanzas', 'create');
	const [factura] = await db
		.select({ pedido_id: facturas.pedido_id, asociada: facturas.factura_asociada_id })
		.from(facturas)
		.where(eq(facturas.id, id));
	if (!factura) error(404, 'Factura no encontrada');
	const resultado = await autorizarFactura(id, user.id);
	await refrescar(id, factura.pedido_id, factura.asociada);
	return resultado;
});

export const eliminarFactura = command(v.number(), async (id) => {
	const user = await requirePermission('finanzas', 'delete');
	const { descartada, numero, pedido_id, factura_asociada_id } = await eliminarSinCae(id, user.id);
	await refrescar(descartada ? null : id, pedido_id, factura_asociada_id);
	return { descartada, numero };
});

export const getPedidosVinculables = query(v.number(), async (facturaId) => {
	await requirePermission('finanzas', 'edit');
	return pedidosVinculables(facturaId);
});

export const vincularFacturaPedido = command(
	v.object({ factura_id: v.number(), pedido_id: v.number() }),
	async (data) => {
		const user = await requirePermission('finanzas', 'edit');
		await vincularPedido(data.factura_id, data.pedido_id, user.id);
		await refrescar(data.factura_id, data.pedido_id);
	}
);

export const desvincularFacturaPedido = command(v.number(), async (facturaId) => {
	const user = await requirePermission('finanzas', 'edit');
	const pedidoId = await desvincularPedido(facturaId, user.id);
	await refrescar(facturaId, pedidoId);
});

async function refrescar(id: number | null, pedidoId: number | null, asociadaId?: number | null) {
	await Promise.all([
		id ? getFactura(id).refresh() : null,
		asociadaId ? getFactura(asociadaId).refresh() : null,
		...(pedidoId
			? [
					getFacturasDePedido(pedidoId).refresh(),
					getPedidoById(pedidoId).refresh(),
					getHistorialPedido(pedidoId).refresh()
				]
			: [])
	]);
}

export const getFacturasCliente = query(v.number(), async (contactoId) => {
	await requirePermission('finanzas', 'view');
	const filas = await db
		.select({
			id: facturas.id,
			tipo: facturas.tipo,
			punto_venta: facturas.punto_venta,
			numero: facturas.numero,
			fecha: facturas.fecha,
			total: facturas.total,
			estado: facturas.estado,
			pedido: pedidos.numero_pedido,
			acreditado:
				sql<number>`coalesce((select sum(nc.total) from facturas nc where nc.factura_asociada_id = ${ref(facturas.id)} and nc.tipo in ('NCA', 'NCB') and nc.estado = 'autorizada'), 0)`.mapWith(
					Number
				)
		})
		.from(facturas)
		.leftJoin(pedidos, eq(pedidos.id, facturas.pedido_id))
		.where(eq(facturas.contacto_id, contactoId))
		.orderBy(desc(facturas.fecha), desc(facturas.id))
		.limit(100);
	return filas.map((f) => ({ ...f, codigo: formatearFactura(f.tipo, f.punto_venta, f.numero) }));
});
