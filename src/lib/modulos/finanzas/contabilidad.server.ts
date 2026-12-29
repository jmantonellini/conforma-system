import { and, eq, inArray, isNotNull, ne, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	cheques,
	comprobante_compra_cuentas,
	comprobantes_compra,
	contactos,
	cuentas_automaticas,
	cuentas_contables,
	cuentas_fondos,
	facturas,
	movimientos_fondos,
	orden_pago_imputaciones,
	orden_pago_medios,
	ordenes_pago,
	proveedores,
	recibo_medios,
	recibos
} from '#lib/server/db/schema/index.ts';
import { facturacionSimulada } from '#lib/server/integraciones/arca-facturacion.ts';
import { condicionPeriodo } from '#lib/server/listados.ts';
import { error } from '@sveltejs/kit';
import { redondearPrecio } from '#lib/utils/precios.ts';
import {
	LIBROS,
	armarRenglones,
	compararAsientos,
	partidasCompra,
	partidasMovimiento,
	partidasPago,
	partidasRechazo,
	partidasRecibo,
	partidasVenta,
	ordenNuevaCuenta,
	type RolContable,
	type TipoCuentaContable,
	type Asiento,
	type Cuentas,
	type Libro,
	type MedioContable,
	type Partida
} from './contabilidad';
import { PLAN_BASICO } from './plan-basico';
import {
	ETIQUETA_MOVIMIENTO,
	MOVIMIENTOS_MANUALES,
	type CategoriaCompra,
	claseFactura,
	esNotaCredito,
	formatearComprobante,
	formatearFactura,
	formatearOrdenPago,
	formatearRecibo
} from './tipos';
import { SALDO_INICIAL, describirCheque } from './tesoreria.server';

export type Alcance = { periodo: string } | { id: number };
type Datos = Omit<Asiento, 'renglones' | 'problemas'> & { partidas: Partida[]; sinCambio: boolean };

const enAlcance = (alcance: Alcance, id: AnyColumn, fecha: AnyColumn | SQL) =>
	'id' in alcance ? eq(id, alcance.id) : condicionPeriodo(fecha, alcance.periodo);

export async function cuentasAutomaticas(): Promise<Cuentas> {
	const filas = await db.select().from(cuentas_automaticas);
	return Object.fromEntries(filas.map((f) => [f.rol, f.cuenta_contable_id]));
}

async function asientosCompras(alcance: Alcance, cuentas: Cuentas): Promise<Datos[]> {
	const condicion = and(
		eq(comprobantes_compra.anulado, false),
		eq(comprobantes_compra.saldo_inicial, false),
		enAlcance(alcance, comprobantes_compra.id, comprobantes_compra.fecha)
	);
	const [filas, imputaciones] = await Promise.all([
		db
			.select({ comprobante: comprobantes_compra, proveedor: contactos.razon_social })
			.from(comprobantes_compra)
			.innerJoin(proveedores, eq(proveedores.id, comprobantes_compra.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(condicion),
		db
			.select({
				comprobante_id: comprobante_compra_cuentas.comprobante_id,
				cuenta_id: comprobante_compra_cuentas.cuenta_contable_id,
				importe: comprobante_compra_cuentas.importe
			})
			.from(comprobante_compra_cuentas)
			.innerJoin(
				comprobantes_compra,
				eq(comprobantes_compra.id, comprobante_compra_cuentas.comprobante_id)
			)
			.where(condicion)
			.orderBy(comprobante_compra_cuentas.id)
	]);
	const porComprobante = Map.groupBy(imputaciones, (i) => i.comprobante_id);
	return filas.map(({ comprobante: c, proveedor }) => ({
		clave: `compra-${c.id}`,
		libro: 'compras',
		fecha: c.fecha,
		concepto: `${formatearComprobante(c.tipo, c.punto_venta, c.numero)} · ${proveedor}`,
		enlace: `finanzas/compras/${c.id}`,
		importado: !!c.origen_externo,
		sinCambio: c.moneda === 'USD' && !c.tipo_cambio,
		partidas: partidasCompra(
			{
				credito: esNotaCredito(c.tipo),
				total: c.total,
				cambio: c.moneda === 'USD' ? (c.tipo_cambio ?? 1) : 1,
				iva: c.iva_21 + c.iva_105 + c.iva_27,
				percepcion_iva: c.percepcion_iva,
				percepcion_iibb: c.percepcion_iibb,
				otros_impuestos: c.otros_impuestos,
				neto: redondearPrecio(c.neto_gravado + c.no_gravado + c.exento),
				imputaciones: porComprobante.get(c.id) ?? []
			},
			cuentas
		)
	}));
}

const columnasMedio = {
	cuenta_contable_id: cuentas_fondos.cuenta_contable_id,
	cuenta_nombre: cuentas_fondos.nombre,
	electronico: sql<boolean>`coalesce(${cheques.electronico}, false)`
};

async function asientosPagos(alcance: Alcance, cuentas: Cuentas): Promise<Datos[]> {
	const condicion = and(
		eq(ordenes_pago.anulado, false),
		enAlcance(alcance, ordenes_pago.id, ordenes_pago.fecha)
	);
	const [filas, medios, cambios] = await Promise.all([
		db
			.select({ orden: ordenes_pago, proveedor: contactos.razon_social })
			.from(ordenes_pago)
			.innerJoin(proveedores, eq(proveedores.id, ordenes_pago.proveedor_id))
			.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
			.where(condicion),
		db
			.select({
				orden_pago_id: orden_pago_medios.orden_pago_id,
				tipo: orden_pago_medios.tipo,
				importe: orden_pago_medios.importe,
				...columnasMedio
			})
			.from(orden_pago_medios)
			.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_medios.orden_pago_id))
			.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, orden_pago_medios.cuenta_id))
			.leftJoin(cheques, eq(cheques.id, orden_pago_medios.cheque_id))
			.where(condicion)
			.orderBy(orden_pago_medios.id),
		db
			.select({
				orden_pago_id: orden_pago_imputaciones.orden_pago_id,
				cambio:
					sql<number>`sum(${orden_pago_imputaciones.importe} * ${comprobantes_compra.tipo_cambio}) / sum(${orden_pago_imputaciones.importe})`.mapWith(
						Number
					)
			})
			.from(orden_pago_imputaciones)
			.innerJoin(ordenes_pago, eq(ordenes_pago.id, orden_pago_imputaciones.orden_pago_id))
			.innerJoin(
				comprobantes_compra,
				eq(comprobantes_compra.id, orden_pago_imputaciones.comprobante_id)
			)
			.where(
				and(condicion, eq(ordenes_pago.moneda, 'USD'), isNotNull(comprobantes_compra.tipo_cambio))
			)
			.groupBy(orden_pago_imputaciones.orden_pago_id)
	]);
	const porOrden = Map.groupBy(medios, (m) => m.orden_pago_id);
	const cambioDe = new Map(cambios.map((c) => [c.orden_pago_id, c.cambio]));
	return filas.map(({ orden: o, proveedor }) => ({
		clave: `pago-${o.id}`,
		libro: 'pagos',
		fecha: o.fecha,
		concepto: `${formatearOrdenPago(o.numero)} · ${proveedor}`,
		enlace: `finanzas/pagos/${o.id}`,
		importado: !!o.origen_externo,
		sinCambio: o.moneda === 'USD' && !cambioDe.has(o.id),
		partidas: partidasPago(
			{
				total: o.total,
				cambio: o.moneda === 'USD' ? (cambioDe.get(o.id) ?? 1) : 1,
				medios: (porOrden.get(o.id) ?? []).map((m): MedioContable => ({ ...m, impuesto: null }))
			},
			cuentas
		)
	}));
}

async function asientosVentas(alcance: Alcance, cuentas: Cuentas): Promise<Datos[]> {
	const filas = await db
		.select()
		.from(facturas)
		.where(
			and(
				or(eq(facturas.estado, 'autorizada'), eq(facturas.tipo, 'DI')),
				facturacionSimulada() ? undefined : eq(facturas.simulada, false),
				enAlcance(alcance, facturas.id, facturas.fecha)
			)
		);
	return filas.map((f) => ({
		clave: `venta-${f.id}`,
		libro: 'ventas',
		fecha: f.fecha,
		concepto: `${formatearFactura(f.tipo, f.punto_venta, f.numero)} · ${f.receptor_razon_social}`,
		enlace: `finanzas/facturas/${f.id}`,
		importado: !!f.origen_externo,
		sinCambio: false,
		partidas: partidasVenta(
			{ credito: claseFactura(f.tipo) === 'credito', total: f.total, iva: f.iva },
			cuentas
		)
	}));
}

async function asientosCobranzas(alcance: Alcance, cuentas: Cuentas): Promise<Datos[]> {
	const condicion = and(eq(recibos.anulado, false), enAlcance(alcance, recibos.id, recibos.fecha));
	const [filas, medios] = await Promise.all([
		db
			.select({ recibo: recibos, cliente: contactos.razon_social })
			.from(recibos)
			.innerJoin(contactos, eq(contactos.id, recibos.contacto_id))
			.where(condicion),
		db
			.select({
				recibo_id: recibo_medios.recibo_id,
				tipo: recibo_medios.tipo,
				importe: recibo_medios.importe,
				impuesto: recibo_medios.impuesto,
				...columnasMedio
			})
			.from(recibo_medios)
			.innerJoin(recibos, eq(recibos.id, recibo_medios.recibo_id))
			.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, recibo_medios.cuenta_id))
			.leftJoin(cheques, eq(cheques.id, recibo_medios.cheque_id))
			.where(condicion)
			.orderBy(recibo_medios.id)
	]);
	const porRecibo = Map.groupBy(medios, (m) => m.recibo_id);
	return filas.map(({ recibo: r, cliente }) => ({
		clave: `cobranza-${r.id}`,
		libro: 'cobranzas',
		fecha: r.fecha,
		concepto: `${r.ajuste ? 'Ajuste de saldo' : formatearRecibo(r.numero)} · ${cliente}`,
		enlace: `finanzas/cobranzas/${r.id}`,
		importado: !!r.origen_externo,
		sinCambio: r.moneda === 'USD' && !r.tipo_cambio,
		partidas: partidasRecibo(
			{
				total: r.total,
				cambio: r.moneda === 'USD' ? (r.tipo_cambio ?? 1) : 1,
				ajuste: r.ajuste,
				medios: porRecibo.get(r.id) ?? []
			},
			cuentas
		)
	}));
}

const TIPOS_TESORERIA = [
	'deposito_cheque',
	'venta_cheque',
	'gasto_bancario',
	'transferencia',
	'ingreso',
	'egreso',
	'ajuste'
] as const;
type TipoTesoreria = (typeof TIPOS_TESORERIA)[number];

async function asientosMovimientos(alcance: Alcance, cuentas: Cuentas): Promise<Datos[]> {
	const contra = alias(movimientos_fondos, 'contra');
	const cuentaContra = alias(cuentas_fondos, 'cuenta_contra');
	const filas = await db
		.select({
			movimiento: movimientos_fondos,
			cuenta: cuentas_fondos,
			electronico: columnasMedio.electronico,
			contra_importe: contra.importe,
			cuenta_contra: cuentaContra
		})
		.from(movimientos_fondos)
		.innerJoin(cuentas_fondos, eq(cuentas_fondos.id, movimientos_fondos.cuenta_id))
		.leftJoin(cheques, eq(cheques.id, movimientos_fondos.cheque_id))
		.leftJoin(contra, eq(contra.id, movimientos_fondos.contrapartida_id))
		.leftJoin(cuentaContra, eq(cuentaContra.id, contra.cuenta_id))
		.where(
			and(
				inArray(movimientos_fondos.tipo, [...TIPOS_TESORERIA]),
				'id' in alcance
					? undefined
					: or(
							ne(movimientos_fondos.tipo, 'transferencia'),
							sql`${movimientos_fondos.importe} < 0`
						),
				enAlcance(alcance, movimientos_fondos.id, movimientos_fondos.fecha)
			)
		);
	return filas.map(({ movimiento: m, cuenta, electronico, contra_importe, cuenta_contra }) => {
		const entreMonedas = !!cuenta_contra && cuenta_contra.moneda !== cuenta.moneda;
		const importe =
			entreMonedas && cuenta.moneda === 'USD' && contra_importe ? -contra_importe : m.importe;
		return {
			clave: `movimiento-${m.id}`,
			libro: 'tesoreria',
			fecha: m.fecha,
			concepto: `${ETIQUETA_MOVIMIENTO[m.tipo]} · ${cuenta.nombre}${m.descripcion ? ` · ${m.descripcion}` : ''}`,
			enlace: `finanzas/cuentas/${cuenta.id}`,
			importado: false,
			sinCambio: cuenta.moneda === 'USD' && !entreMonedas,
			partidas: partidasMovimiento(
				{
					tipo: m.tipo as TipoTesoreria,
					importe,
					cuenta_contable_id: cuenta.cuenta_contable_id,
					cuenta_nombre: cuenta.nombre,
					contracuenta_id: m.cuenta_contable_id,
					saldo_inicial: m.tipo === 'ajuste' && m.descripcion === SALDO_INICIAL,
					electronico,
					con_cheque: !!m.cheque_id,
					destino: cuenta_contra
						? {
								cuenta_contable_id: cuenta_contra.cuenta_contable_id,
								cuenta_nombre: cuenta_contra.nombre
							}
						: null
				},
				cuentas
			)
		};
	});
}

async function asientosRechazos(alcance: Alcance, cuentas: Cuentas): Promise<Datos[]> {
	const filas = await db
		.select()
		.from(cheques)
		.where(
			and(
				eq(cheques.tipo, 'tercero'),
				eq(cheques.estado, 'rechazado'),
				enAlcance(alcance, cheques.id, cheques.fecha_estado)
			)
		);
	return filas.map((c) => ({
		clave: `rechazo-${c.id}`,
		libro: 'tesoreria',
		fecha: c.fecha_estado ?? c.fecha_pago,
		concepto: `Rechazo de ${describirCheque(c)}`,
		enlace: 'finanzas/cheques',
		importado: false,
		sinCambio: c.moneda === 'USD',
		partidas: partidasRechazo(c, cuentas)
	}));
}

const CARGADORES: Record<Libro, ((alcance: Alcance, cuentas: Cuentas) => Promise<Datos[]>)[]> = {
	compras: [asientosCompras],
	pagos: [asientosPagos],
	ventas: [asientosVentas],
	cobranzas: [asientosCobranzas],
	tesoreria: [asientosMovimientos, asientosRechazos]
};

function terminar({ partidas, sinCambio, ...datos }: Datos, cuentas: Cuentas): Asiento {
	const { renglones, problemas } = armarRenglones(partidas, cuentas);
	if (sinCambio) problemas.push('Está en dólares y no tiene tipo de cambio');
	return { ...datos, renglones, problemas };
}

export async function asientosDe(periodo: string, libros: readonly Libro[] = LIBROS) {
	const cuentas = await cuentasAutomaticas();
	const datos = await Promise.all(
		libros.flatMap((libro) => CARGADORES[libro].map((cargar) => cargar({ periodo }, cuentas)))
	);
	return datos
		.flat()
		.map((d) => terminar(d, cuentas))
		.filter((a) => a.renglones.length)
		.sort(compararAsientos);
}

export async function asientoDe(libro: Libro, id: number) {
	const cuentas = await cuentasAutomaticas();
	const [datos] = await CARGADORES[libro][0]({ id }, cuentas);
	return datos ? terminar(datos, cuentas) : null;
}

export async function cuentasImputables(tx: Tx, ids: number[]) {
	const unicas = [...new Set(ids)];
	if (!unicas.length) return [];
	const filas = await tx
		.select()
		.from(cuentas_contables)
		.where(inArray(cuentas_contables.id, unicas));
	if (filas.length !== unicas.length || filas.some((c) => !c.imputable)) {
		error(400, 'Elegí una cuenta contable válida');
	}
	return filas;
}

export async function guardarCuentaContableTx(
	tx: Tx,
	{
		id,
		...data
	}: {
		id?: number;
		codigo: string;
		nombre: string;
		tipo: TipoCuentaContable;
		padre_id: number | null;
		categoria: CategoriaCompra | null;
		activa: boolean;
	}
) {
	const [repetida] = await tx
		.select({ id: cuentas_contables.id })
		.from(cuentas_contables)
		.where(
			and(eq(cuentas_contables.codigo, data.codigo), id ? ne(cuentas_contables.id, id) : undefined)
		);
	if (repetida) error(400, `Ya existe una cuenta con el código ${data.codigo}`);
	const [padre] = data.padre_id
		? await tx.select().from(cuentas_contables).where(eq(cuentas_contables.id, data.padre_id))
		: [];
	if (data.padre_id && (!padre || padre.imputable)) error(400, 'Elegí un grupo válido');
	if (padre && padre.id === id) error(400, 'Una cuenta no puede estar dentro de sí misma');
	const valores = { ...data, tipo: padre?.tipo ?? data.tipo };
	if (!id) {
		await tx.insert(cuentas_contables).values({
			...valores,
			orden: ordenNuevaCuenta(data.codigo)
		});
		return;
	}
	const [actual] = await tx.select().from(cuentas_contables).where(eq(cuentas_contables.id, id));
	if (!actual) error(404, 'Cuenta no encontrada');
	if (!actual.imputable && actual.padre_id !== data.padre_id) {
		error(400, 'Un grupo no se puede mover');
	}
	await tx
		.update(cuentas_contables)
		.set({
			...valores,
			orden: actual.padre_id === data.padre_id ? actual.orden : ordenNuevaCuenta(data.codigo)
		})
		.where(eq(cuentas_contables.id, id));
}

export async function guardarCuentaAutomaticaTx(
	tx: Tx,
	{ rol, cuenta_id }: { rol: RolContable; cuenta_id: number | null }
) {
	await tx.delete(cuentas_automaticas).where(eq(cuentas_automaticas.rol, rol));
	if (!cuenta_id) return;
	await cuentasImputables(tx, [cuenta_id]);
	await tx.insert(cuentas_automaticas).values({ rol, cuenta_contable_id: cuenta_id });
}

export async function crearPlanBasicoTx(tx: Tx) {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext('plan_cuentas'))`);
	const [existente] = await tx
		.select({ id: cuentas_contables.id })
		.from(cuentas_contables)
		.limit(1);
	if (existente) error(400, 'Ya hay un plan de cuentas cargado');
	const grupos = new Set(PLAN_BASICO.map((c) => c.padre));
	const ids = new Map<string, number>();
	const roles: { rol: RolContable; cuenta_contable_id: number }[] = [];
	for (const { padre, roles: propios = [], ...cuenta } of PLAN_BASICO) {
		const [{ id }] = await tx
			.insert(cuentas_contables)
			.values({
				...cuenta,
				orden: cuenta.codigo,
				imputable: !grupos.has(cuenta.codigo),
				padre_id: padre ? ids.get(padre) : null
			})
			.returning({ id: cuentas_contables.id });
		ids.set(cuenta.codigo, id);
		roles.push(...propios.map((rol) => ({ rol, cuenta_contable_id: id })));
	}
	await tx.insert(cuentas_automaticas).values(roles);
}

export async function asignarCuentaMovimientoTx(
	tx: Tx,
	{ id, cuenta_id }: { id: number; cuenta_id: number }
) {
	const [movimiento] = await tx
		.select()
		.from(movimientos_fondos)
		.where(eq(movimientos_fondos.id, id))
		.for('update');
	if (!movimiento) error(404, 'Movimiento no encontrado');
	if (!(MOVIMIENTOS_MANUALES as readonly string[]).includes(movimiento.tipo)) {
		error(400, 'La cuenta de este movimiento sale del comprobante');
	}
	await cuentasImputables(tx, [cuenta_id]);
	await tx
		.update(movimientos_fondos)
		.set({ cuenta_contable_id: cuenta_id })
		.where(eq(movimientos_fondos.id, id));
}
