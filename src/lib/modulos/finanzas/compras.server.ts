import { error } from '@sveltejs/kit';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import type { db, Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { fechaDesdeInput, formatearFecha } from '#lib/utils/fechas.ts';
import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
import { esCuitValido } from '#lib/utils/cuit.ts';
import {
	comprobante_compra_cuentas,
	comprobantes_compra,
	contactos,
	cuentas_contables,
	orden_pago_imputaciones,
	ordenes_compra,
	ordenes_pago,
	proveedores
} from '#lib/server/db/schema/index.ts';
import { cuentasImputables } from './contabilidad.server';
import { ref } from './sql.server';
import { ETIQUETA_CATEGORIA, formatearComprobante, type CategoriaCompra } from './tipos';
import type {
	DatosComprobante,
	DatosEdicionComprobante,
	DatosFiscales,
	DatosProveedorRapido
} from './compras.schema';

export type ImputacionCompra = { cuenta_id: number; importe: number };

export async function guardarImputacionesTx(
	tx: Tx,
	comprobanteId: number,
	neto: number,
	imputaciones: ImputacionCompra[]
) {
	const suma = redondearPrecio(imputaciones.reduce((s, i) => s + i.importe, 0));
	if (imputaciones.length && Math.abs(suma - neto) > 0.009) {
		error(400, 'Las cuentas contables tienen que sumar el neto del comprobante');
	}
	if (new Set(imputaciones.map((i) => i.cuenta_id)).size !== imputaciones.length) {
		error(400, 'Hay una cuenta contable repetida');
	}
	await cuentasImputables(
		tx,
		imputaciones.map((i) => i.cuenta_id)
	);
	await tx
		.delete(comprobante_compra_cuentas)
		.where(eq(comprobante_compra_cuentas.comprobante_id, comprobanteId));
	if (!imputaciones.length) return;
	await tx.insert(comprobante_compra_cuentas).values(
		imputaciones.map((i) => ({
			comprobante_id: comprobanteId,
			cuenta_contable_id: i.cuenta_id,
			importe: i.importe
		}))
	);
}

export async function categoriaDeCuentasTx(
	tx: Tx,
	imputaciones: ImputacionCompra[],
	porDefecto: CategoriaCompra
) {
	if (!imputaciones.length) return porDefecto;
	const principal = imputaciones.reduce((a, b) => (b.importe > a.importe ? b : a));
	const [cuenta] = await cuentasImputables(tx, [principal.cuenta_id]);
	return cuenta.categoria ?? porDefecto;
}

export const imputadoComprobante = sql<number>`coalesce((
	select sum(${ref(orden_pago_imputaciones.importe)})
	from ${orden_pago_imputaciones}
	join ${ordenes_pago} on ${ref(ordenes_pago.id)} = ${ref(orden_pago_imputaciones.orden_pago_id)}
	where ${ref(orden_pago_imputaciones.comprobante_id)} = ${ref(comprobantes_compra.id)}
		and not ${ref(ordenes_pago.anulado)}
), 0)`.mapWith(Number);

export const saldoComprobante =
	sql<number>`(${ref(comprobantes_compra.total)} - ${ref(comprobantes_compra.pagado_previo)} - (${imputadoComprobante}))`.mapWith(
		Number
	);

export async function anularComprobanteTx(tx: Tx, id: number) {
	const [bloqueado] = await tx
		.select({ id: comprobantes_compra.id })
		.from(comprobantes_compra)
		.where(eq(comprobantes_compra.id, id))
		.for('update');
	if (!bloqueado) error(404, 'Comprobante no encontrado');
	const [comprobante] = await tx
		.select({ proveedor_id: comprobantes_compra.proveedor_id, imputado: imputadoComprobante })
		.from(comprobantes_compra)
		.where(eq(comprobantes_compra.id, id));
	if (comprobante.imputado > 0) {
		error(400, 'El comprobante tiene pagos: anulá primero las órdenes de pago');
	}
	await tx.update(comprobantes_compra).set({ anulado: true }).where(eq(comprobantes_compra.id, id));
	return comprobante.proveedor_id;
}

export const esCredito = sql<boolean>`${comprobantes_compra.tipo} like 'NC%'`;

export const comprobanteVigente = eq(comprobantes_compra.anulado, false);

export const pendienteDeProveedor = (proveedorId: number) =>
	and(
		eq(comprobantes_compra.proveedor_id, proveedorId),
		comprobanteVigente,
		sql`${saldoComprobante} > 0.009`
	);

export function saldosDeComprobantes(ejecutor: Tx | typeof db) {
	const pagos = ejecutor.$with('pagos_comprobante').as(
		ejecutor
			.select({
				comprobante_id: orden_pago_imputaciones.comprobante_id,
				imputado: sql<number>`sum(${orden_pago_imputaciones.importe})`.as('imputado')
			})
			.from(orden_pago_imputaciones)
			.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_imputaciones.orden_pago_id))
			.where(eq(ordenes_pago.anulado, false))
			.groupBy(orden_pago_imputaciones.comprobante_id)
	);
	const saldo =
		sql<number>`(${comprobantes_compra.total} - ${comprobantes_compra.pagado_previo} - coalesce(${pagos.imputado}, 0))`.mapWith(
			Number
		);
	return { pagos, saldo, conSaldo: and(comprobanteVigente, sql`${saldo} > 0.009`) };
}

export function deudasPorProveedor(ejecutor: Tx | typeof db) {
	const { pagos, saldo, conSaldo } = saldosDeComprobantes(ejecutor);
	return ejecutor
		.with(pagos)
		.select({
			proveedor_id: comprobantes_compra.proveedor_id,
			moneda: comprobantes_compra.moneda,
			comprobantes: sql<number>`count(*)`.mapWith(Number),
			saldo: sql<number>`sum(case when ${esCredito} then -${saldo} else ${saldo} end)`.mapWith(
				Number
			),
			vencido:
				sql<number>`coalesce(sum(${saldo}) filter (where not (${esCredito}) and ${comprobantes_compra.fecha_vencimiento} < now()), 0)`.mapWith(
					Number
				),
			proximo_vencimiento: sql<Date | null>`min(${comprobantes_compra.fecha_vencimiento}) filter (where not (${esCredito}))`
		})
		.from(comprobantes_compra)
		.leftJoin(pagos, eq(pagos.comprobante_id, comprobantes_compra.id))
		.where(conSaldo)
		.groupBy(comprobantes_compra.proveedor_id, comprobantes_compra.moneda);
}

export function anticiposPorProveedor(ejecutor: Tx | typeof db, proveedorId?: number) {
	const delProveedor = proveedorId ? eq(ordenes_pago.proveedor_id, proveedorId) : undefined;
	const aplicado = ejecutor.$with('aplicado_orden').as(
		ejecutor
			.select({
				orden_pago_id: orden_pago_imputaciones.orden_pago_id,
				imputado:
					sql<number>`sum(case when ${esCredito} then -${orden_pago_imputaciones.importe} else ${orden_pago_imputaciones.importe} end)`.as(
						'imputado'
					)
			})
			.from(orden_pago_imputaciones)
			.innerJoin(
				comprobantes_compra,
				eq(comprobantes_compra.id, orden_pago_imputaciones.comprobante_id)
			)
			.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_imputaciones.orden_pago_id))
			.where(delProveedor)
			.groupBy(orden_pago_imputaciones.orden_pago_id)
	);
	const saldo = sql<number>`${ordenes_pago.total} - coalesce(${aplicado.imputado}, 0)`;
	return ejecutor
		.with(aplicado)
		.select({
			proveedor_id: ordenes_pago.proveedor_id,
			moneda: ordenes_pago.moneda,
			saldo: sql<number>`sum(${saldo})`.mapWith(Number)
		})
		.from(ordenes_pago)
		.leftJoin(aplicado, eq(aplicado.orden_pago_id, ordenes_pago.id))
		.where(and(eq(ordenes_pago.anulado, false), delProveedor, sql`${saldo} > 0.009`))
		.groupBy(ordenes_pago.proveedor_id, ordenes_pago.moneda);
}

export async function condicionesDeProveedor(tx: Tx | typeof db, id: number) {
	const [condiciones] = await tx
		.select({
			plazo_pago_dias: proveedores.plazo_pago_dias,
			categoria_gasto: proveedores.categoria_gasto
		})
		.from(proveedores)
		.where(eq(proveedores.id, id));
	if (!condiciones) return null;
	const [ultima] = await tx
		.select({ cuenta_id: comprobante_compra_cuentas.cuenta_contable_id })
		.from(comprobante_compra_cuentas)
		.innerJoin(
			comprobantes_compra,
			eq(comprobantes_compra.id, comprobante_compra_cuentas.comprobante_id)
		)
		.innerJoin(
			cuentas_contables,
			eq(cuentas_contables.id, comprobante_compra_cuentas.cuenta_contable_id)
		)
		.where(
			and(
				eq(comprobantes_compra.proveedor_id, id),
				eq(comprobantes_compra.anulado, false),
				eq(cuentas_contables.activa, true)
			)
		)
		.orderBy(
			desc(comprobantes_compra.fecha),
			desc(comprobantes_compra.id),
			desc(comprobante_compra_cuentas.importe)
		)
		.limit(1);
	return { ...condiciones, cuenta_sugerida: ultima?.cuenta_id ?? null };
}

export async function crearProveedorRapidoTx(tx: Tx, data: DatosProveedorRapido) {
	if (data.cuit && !esCuitValido(data.cuit)) error(400, 'El CUIT no es válido');
	const [existente] = data.cuit
		? await tx.select().from(contactos).where(eq(contactos.cuit, data.cuit))
		: [];
	const contacto =
		existente ??
		(
			await tx
				.insert(contactos)
				.values({ razon_social: data.razon_social, cuit: data.cuit || null })
				.returning()
		)[0];
	const [ya] = await tx
		.select({ id: proveedores.id })
		.from(proveedores)
		.where(eq(proveedores.contacto_id, contacto.id));
	if (ya) {
		await tx
			.update(proveedores)
			.set({
				condicion_iva: data.condicion_iva,
				regimen_ganancias: data.regimen_ganancias || null
			})
			.where(eq(proveedores.id, ya.id));
		return ya.id;
	}
	const [proveedor] = await tx
		.insert(proveedores)
		.values({
			contacto_id: contacto.id,
			condicion_iva: data.condicion_iva,
			regimen_ganancias: data.regimen_ganancias || null
		})
		.returning({ id: proveedores.id });
	return proveedor.id;
}

export async function guardarDatosFiscalesTx(tx: Tx, { id, ...datos }: DatosFiscales) {
	await tx
		.update(proveedores)
		.set({
			...datos,
			regimen_ganancias: datos.regimen_ganancias || null,
			cbu: datos.cbu || null,
			alias: datos.alias || null
		})
		.where(eq(proveedores.id, id));
	if (datos.plazo_pago_dias) {
		await tx
			.update(comprobantes_compra)
			.set({
				fecha_vencimiento: sql`${comprobantes_compra.fecha} + make_interval(days => ${datos.plazo_pago_dias})`
			})
			.where(
				and(
					pendienteDeProveedor(id),
					sql`(${comprobantes_compra.fecha_vencimiento} is null or ${comprobantes_compra.fecha_vencimiento} = ${comprobantes_compra.fecha})`
				)
			);
	}
	if (datos.categoria_gasto) {
		await tx
			.update(comprobantes_compra)
			.set({ categoria: datos.categoria_gasto })
			.where(
				and(eq(comprobantes_compra.proveedor_id, id), eq(comprobantes_compra.categoria, 'otros'))
			);
	}
}

type Importes<K extends keyof DatosComprobante> = Pick<DatosComprobante, K>;

const totalDe = (data: DatosComprobante) =>
	redondearPrecio(
		data.neto_gravado +
			data.iva_21 +
			data.iva_105 +
			data.iva_27 +
			data.no_gravado +
			data.exento +
			data.percepcion_iva +
			data.percepcion_iibb +
			data.otros_impuestos
	);

const netoDe = (data: Importes<'neto_gravado' | 'no_gravado' | 'exento'>) =>
	redondearPrecio(data.neto_gravado + data.no_gravado + data.exento);

async function validarComprobanteTx(tx: Tx, data: DatosComprobante, id?: number) {
	await exigirExistentes(tx, proveedores, data.proveedor_id, 'Proveedor no encontrado');
	const repetido =
		data.numero !== undefined
			? await tx
					.select({ id: comprobantes_compra.id })
					.from(comprobantes_compra)
					.where(
						and(
							eq(comprobantes_compra.proveedor_id, data.proveedor_id),
							eq(comprobantes_compra.tipo, data.tipo),
							eq(comprobantes_compra.punto_venta, data.punto_venta ?? 0),
							eq(comprobantes_compra.numero, data.numero),
							eq(comprobantes_compra.anulado, false),
							id ? ne(comprobantes_compra.id, id) : undefined
						)
					)
			: [];
	if (repetido.length) error(400, 'Ese comprobante ya está cargado para el proveedor');
	if (!data.orden_compra_id) return;
	const [orden] = await tx
		.select({ proveedor_id: ordenes_compra.proveedor_id })
		.from(ordenes_compra)
		.where(eq(ordenes_compra.id, data.orden_compra_id));
	if (orden?.proveedor_id !== data.proveedor_id) {
		error(400, 'La orden de compra es de otro proveedor');
	}
}

const columnasCargadas = (data: DatosComprobante) => ({
	punto_venta: data.punto_venta ?? 0,
	numero: data.numero ?? null,
	fecha: fechaDesdeInput(data.fecha),
	fecha_vencimiento: data.fecha_vencimiento ? fechaDesdeInput(data.fecha_vencimiento) : null,
	descripcion: data.descripcion || null,
	orden_compra_id: data.orden_compra_id ?? null
});

const cambioDe = (data: DatosComprobante) =>
	data.moneda === 'USD' ? (data.tipo_cambio ?? null) : null;

export async function crearComprobanteTx(tx: Tx, data: DatosComprobante, usuarioId: number) {
	const total = totalDe(data);
	if (total <= 0) error(400, 'El comprobante no tiene importes');
	await validarComprobanteTx(tx, data);
	const { imputaciones, ...datos } = data;
	const [creado] = await tx
		.insert(comprobantes_compra)
		.values({
			...datos,
			...columnasCargadas(data),
			categoria: await categoriaDeCuentasTx(tx, imputaciones, datos.categoria),
			tipo_cambio: cambioDe(data),
			total,
			regimen_ganancias: data.regimen_ganancias || null,
			usuario_id: usuarioId
		})
		.returning({ id: comprobantes_compra.id });
	await guardarImputacionesTx(tx, creado.id, netoDe(data), imputaciones);
	return creado;
}

export async function editarComprobanteTx(
	tx: Tx,
	{ id, ...data }: DatosEdicionComprobante,
	usuarioId: number
) {
	const [actual] = await tx
		.select()
		.from(comprobantes_compra)
		.where(eq(comprobantes_compra.id, id))
		.for('update');
	if (!actual) error(404, 'Comprobante no encontrado');
	if (actual.anulado) error(400, 'El comprobante está anulado');
	const [{ imputado }] = await tx
		.select({ imputado: imputadoComprobante })
		.from(comprobantes_compra)
		.where(eq(comprobantes_compra.id, id));
	const conPagos = imputado > 0.009 || actual.pagado_previo > 0.009;
	const definitivo = {
		...data,
		proveedor_id: actual.proveedor_id,
		tipo: conPagos ? actual.tipo : data.tipo
	};
	await validarComprobanteTx(tx, definitivo, id);
	const total = totalDe(data);
	if (!conPagos && total <= 0) error(400, 'El comprobante no tiene importes');
	const cambios = {
		...columnasCargadas(data),
		categoria: await categoriaDeCuentasTx(tx, data.imputaciones, data.categoria),
		...(conPagos
			? {}
			: {
					tipo: data.tipo,
					moneda: data.moneda,
					tipo_cambio: cambioDe(data),
					neto_gravado: data.neto_gravado,
					iva_21: data.iva_21,
					iva_105: data.iva_105,
					iva_27: data.iva_27,
					no_gravado: data.no_gravado,
					exento: data.exento,
					percepcion_iva: data.percepcion_iva,
					percepcion_iibb: data.percepcion_iibb,
					otros_impuestos: data.otros_impuestos,
					regimen_ganancias: data.regimen_ganancias || null,
					total
				})
	};
	const [nuevo] = await tx
		.update(comprobantes_compra)
		.set(cambios)
		.where(eq(comprobantes_compra.id, id))
		.returning();
	const anteriores = await tx
		.select({
			cuenta_id: comprobante_compra_cuentas.cuenta_contable_id,
			importe: comprobante_compra_cuentas.importe
		})
		.from(comprobante_compra_cuentas)
		.where(eq(comprobante_compra_cuentas.comprobante_id, id));
	await guardarImputacionesTx(tx, id, netoDe(nuevo), data.imputaciones);
	const firma = (lista: typeof anteriores) =>
		lista
			.map((i) => `${i.cuenta_id}:${i.importe}`)
			.sort()
			.join();
	const codigo = (c: typeof actual) => formatearComprobante(c.tipo, c.punto_venta, c.numero);
	const detalle = [
		codigo(actual) !== codigo(nuevo) && `${codigo(actual)} → ${codigo(nuevo)}`,
		actual.fecha.getTime() !== nuevo.fecha.getTime() &&
			`Fecha: ${formatearFecha(actual.fecha)} → ${formatearFecha(nuevo.fecha)}`,
		actual.fecha_vencimiento?.getTime() !== nuevo.fecha_vencimiento?.getTime() &&
			`Vencimiento: ${formatearFecha(actual.fecha_vencimiento) || 'sin fecha'} → ${formatearFecha(nuevo.fecha_vencimiento) || 'sin fecha'}`,
		actual.total !== nuevo.total &&
			`Total: ${formatearMoneda(actual.total, actual.moneda)} → ${formatearMoneda(nuevo.total, nuevo.moneda)}`,
		actual.categoria !== nuevo.categoria &&
			`Categoría: ${ETIQUETA_CATEGORIA[actual.categoria]} → ${ETIQUETA_CATEGORIA[nuevo.categoria]}`,
		firma(anteriores) !== firma(data.imputaciones) && 'Cuentas contables modificadas',
		actual.descripcion !== nuevo.descripcion && 'Detalle modificado'
	].filter(Boolean);
	if (detalle.length) {
		await registrarAuditoria(tx, {
			entidad: 'comprobante_compra',
			entidadId: id,
			usuarioId,
			accion: 'edicion',
			detalle: detalle.join(' · ')
		});
	}
	return actual.proveedor_id;
}
