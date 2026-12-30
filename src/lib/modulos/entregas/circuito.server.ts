import { error } from '@sveltejs/kit';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { registrarAuditoria, type AccionAuditada } from '#lib/server/auditoria.ts';
import type { Tx } from '#lib/server/db/index.ts';
import {
	adjuntos,
	controlaStockInsumo,
	insumos,
	lugares,
	movimientos_insumos,
	nombreInsumo,
	orden_entrega_lineas,
	ordenes_entrega,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import {
	obtenerSaldoInsumoTx,
	registrarMovimientoInsumoTx
} from '#lib/modulos/insumos/inventario.server.ts';
import { hayStockSuficiente } from '#lib/modulos/insumos/inventario.ts';
import { enUnidadBase } from '#lib/modulos/insumos/presentaciones.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { lugarAccesible, type AccesoEntregas } from './acceso.server';
import type { DatosEntregar, DatosPreparar } from './ordenes.schema';
import { bloquearOrdenTx, lineasDeOrdenTx } from './ordenes.server';
import { fechaDeEntrega, formatearOrdenEntrega } from './tipos';

export type Actor = { acceso: AccesoEntregas; empleadoId: number | null };
type Orden = Awaited<ReturnType<typeof bloquearOrdenTx>>;
type Necesidad = { insumo_id: number; cantidad: number };

const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4 });

function sumarPorInsumo(lineas: { insumo_id: number; factor: number; cantidad: number }[]) {
	const totales = new Map<number, number>();
	for (const { insumo_id, factor, cantidad } of lineas) {
		totales.set(insumo_id, (totales.get(insumo_id) ?? 0) + enUnidadBase(cantidad, factor));
	}
	return Array.from(totales, ([insumo_id, cantidad]): Necesidad => ({ insumo_id, cantidad }))
		.filter(({ cantidad }) => cantidad > 0)
		.sort((a, b) => a.insumo_id - b.insumo_id);
}

async function exigirStockTx(tx: Tx, depositoId: number, necesidades: Necesidad[]) {
	if (!necesidades.length) return;
	const usados = await tx
		.select({
			id: insumos.id,
			nombre: nombreInsumo,
			unidad: unidadInsumo,
			controla_stock: controlaStockInsumo
		})
		.from(insumos)
		.where(
			inArray(
				insumos.id,
				necesidades.map((necesidad) => necesidad.insumo_id)
			)
		)
		.orderBy(asc(insumos.id))
		.for('update');
	const faltantes: string[] = [];
	for (const { insumo_id, cantidad } of necesidades) {
		const insumo = usados.find((usado) => usado.id === insumo_id);
		if (!insumo?.controla_stock) continue;
		const stock = await obtenerSaldoInsumoTx(tx, insumo_id, depositoId);
		if (!hayStockSuficiente(stock, cantidad)) {
			faltantes.push(
				`${insumo.nombre} (hay ${formato.format(stock)} de ${formato.format(cantidad)} ${insumo.unidad})`
			);
		}
	}
	if (faltantes.length) error(400, `Falta stock en el depósito: ${faltantes.join(', ')}`);
}

async function moverTx(
	tx: Tx,
	orden: Orden,
	tipo: 'consumo' | 'ajuste_entrada',
	necesidades: Necesidad[],
	{ acceso, empleadoId }: Actor
) {
	if (!necesidades.length) return;
	if (!empleadoId) {
		error(
			400,
			'Tu usuario no está vinculado a un empleado. Pedile a un administrador que lo asigne'
		);
	}
	const [lugar] = await tx
		.select({ nombre: lugares.nombre })
		.from(lugares)
		.where(eq(lugares.id, orden.lugar_id));
	const codigo = formatearOrdenEntrega(orden.numero);
	for (const { insumo_id, cantidad } of necesidades) {
		await registrarMovimientoInsumoTx(tx, {
			insumo_id,
			tipo,
			cantidad,
			deposito_id: orden.deposito_id,
			orden_entrega_id: orden.id,
			empleado_id: empleadoId,
			usuario_id: acceso.usuarioId,
			motivo: `${tipo === 'consumo' ? 'Entrega' : 'Devolución de'} ${codigo} · ${lugar.nombre}`
		});
	}
}

async function emparejarLineasTx<T extends { linea_id: number }>(
	tx: Tx,
	ordenId: number,
	recibidas: T[]
) {
	const lineas = await lineasDeOrdenTx(tx, ordenId);
	if (
		recibidas.length !== lineas.length ||
		recibidas.some((r) => !lineas.some((linea) => linea.id === r.linea_id))
	) {
		error(409, 'La orden cambió mientras la tenías abierta: actualizá la pantalla');
	}
	return lineas.map((linea) => ({
		linea,
		datos: recibidas.find((recibida) => recibida.linea_id === linea.id)!
	}));
}

async function cambiarEstadoTx(
	tx: Tx,
	orden: Orden,
	cambios: Partial<typeof ordenes_entrega.$inferInsert>,
	accion: AccionAuditada,
	detalle: string,
	{ acceso }: Actor
) {
	await tx
		.update(ordenes_entrega)
		.set({ ...cambios, updated_at: new Date() })
		.where(eq(ordenes_entrega.id, orden.id));
	await registrarAuditoria(tx, {
		entidad: 'orden_entrega',
		entidadId: orden.id,
		usuarioId: acceso.usuarioId,
		accion,
		detalle
	});
}

const resumenFaltantes = (cantidad: number, texto: string) =>
	cantidad ? `${cantidad} ${cantidad === 1 ? 'renglón' : 'renglones'} ${texto}` : '';

export async function prepararOrdenTx(tx: Tx, datos: DatosPreparar, actor: Actor) {
	const orden = await bloquearOrdenTx(tx, datos.id, 'preparar', actor.acceso);
	const pares = await emparejarLineasTx(tx, orden.id, datos.lineas);
	const nuevos = pares.flatMap(({ linea, datos: { insumo_id } }) =>
		insumo_id && insumo_id !== linea.insumo_id ? [insumo_id] : []
	);
	const involucrados = nuevos.length
		? await tx
				.select({ id: insumos.id, activo: insumos.activo, grupo: insumos.grupo_reposicion_id })
				.from(insumos)
				.where(inArray(insumos.id, [...nuevos, ...pares.map(({ linea }) => linea.insumo_id)]))
		: [];
	const preparadas = pares.map(({ linea, datos: { insumo_id, cantidad } }) => {
		if (!insumo_id || insumo_id === linea.insumo_id) {
			return { ...linea, cantidad_preparada: cantidad };
		}
		const reemplazo = involucrados.find((insumo) => insumo.id === insumo_id);
		const original = involucrados.find((insumo) => insumo.id === linea.insumo_id);
		if (!reemplazo?.activo || !reemplazo.grupo || reemplazo.grupo !== original?.grupo) {
			error(400, 'Solo se reemplaza por otro insumo del mismo grupo');
		}
		return {
			...linea,
			insumo_id,
			insumo_pedido_id: linea.insumo_pedido_id ?? linea.insumo_id,
			presentacion_id: null,
			cantidad_preparada: cantidad
		};
	});
	if (!preparadas.some((linea) => linea.cantidad_preparada > 0)) {
		error(400, 'Prepará al menos un renglón o anulá la orden');
	}
	await exigirStockTx(
		tx,
		orden.deposito_id,
		sumarPorInsumo(preparadas.map((l) => ({ ...l, cantidad: l.cantidad_preparada })))
	);
	for (const linea of preparadas) {
		await tx
			.update(orden_entrega_lineas)
			.set({
				insumo_id: linea.insumo_id,
				insumo_pedido_id: linea.insumo_pedido_id,
				presentacion_id: linea.presentacion_id,
				cantidad_preparada: linea.cantidad_preparada
			})
			.where(eq(orden_entrega_lineas.id, linea.id));
	}
	const incompletas = preparadas.filter((l) => l.cantidad_preparada < l.cantidad).length;
	await cambiarEstadoTx(
		tx,
		orden,
		{ estado: 'preparada' },
		'preparacion',
		resumenFaltantes(incompletas, 'con menos de lo pedido'),
		actor
	);
}

const preparado = (lineas: Awaited<ReturnType<typeof lineasDeOrdenTx>>) =>
	sumarPorInsumo(lineas.map((l) => ({ ...l, cantidad: l.cantidad_preparada ?? 0 })));

export async function cargarOrdenTx(tx: Tx, id: number, actor: Actor) {
	const orden = await bloquearOrdenTx(tx, id, 'cargar', actor.acceso);
	const necesidades = preparado(await lineasDeOrdenTx(tx, id));
	await exigirStockTx(tx, orden.deposito_id, necesidades);
	await moverTx(tx, orden, 'consumo', necesidades, actor);
	await cambiarEstadoTx(tx, orden, { estado: 'en_vehiculo' }, 'carga', '', actor);
}

export async function reabrirOrdenTx(tx: Tx, id: number, actor: Actor) {
	const orden = await bloquearOrdenTx(tx, id, 'reabrir', actor.acceso);
	await tx
		.update(orden_entrega_lineas)
		.set({ cantidad_preparada: null })
		.where(eq(orden_entrega_lineas.orden_entrega_id, id));
	await cambiarEstadoTx(tx, orden, { estado: 'por_preparar' }, 'reapertura', '', actor);
}

export type Comprobante = Pick<
	typeof adjuntos.$inferInsert,
	'categoria' | 'nombre_original' | 'archivo_key' | 'tamano_bytes' | 'miniatura'
>;

export async function entregaRegistrada(
	ejecutor: Ejecutor,
	{ id, clave }: Pick<DatosEntregar, 'id' | 'clave'>,
	acceso: AccesoEntregas
) {
	const [orden] = await ejecutor
		.select({ clave: ordenes_entrega.entrega_clave })
		.from(ordenes_entrega)
		.where(and(eq(ordenes_entrega.id, id), lugarAccesible(ordenes_entrega.lugar_id, acceso)))
		.for('update');
	if (!orden) error(404, 'Orden de entrega no encontrada');
	return orden.clave === clave;
}

export async function entregarOrdenTx(
	tx: Tx,
	datos: DatosEntregar,
	actor: Actor,
	comprobantes: Comprobante[] = []
) {
	if (await entregaRegistrada(tx, datos, actor.acceso)) return false;
	const orden = await bloquearOrdenTx(tx, datos.id, 'entregar', actor.acceso);
	const pares = await emparejarLineasTx(tx, orden.id, datos.lineas);
	const lineas = pares.map(({ linea, datos: { cantidad } }) => {
		const cantidad_preparada = linea.cantidad_preparada ?? 0;
		if (cantidad > cantidad_preparada) error(400, 'No se puede entregar más de lo preparado');
		return { ...linea, cantidad_preparada, cantidad_entregada: cantidad };
	});
	if (!lineas.some((linea) => linea.cantidad_entregada > 0)) {
		error(400, 'Indicá al menos una cantidad entregada o anulá la orden');
	}
	if (orden.estado === 'preparada') {
		const entregado = sumarPorInsumo(lineas.map((l) => ({ ...l, cantidad: l.cantidad_entregada })));
		await exigirStockTx(tx, orden.deposito_id, entregado);
		await moverTx(tx, orden, 'consumo', entregado, actor);
	} else {
		const vuelve = sumarPorInsumo(
			lineas.map((l) => ({ ...l, cantidad: l.cantidad_preparada - l.cantidad_entregada }))
		);
		await moverTx(tx, orden, 'ajuste_entrada', vuelve, actor);
	}
	for (const linea of lineas) {
		await tx
			.update(orden_entrega_lineas)
			.set({
				cantidad_entregada: linea.cantidad_entregada,
				costo_unitario: sql`(select ${insumos.costo_unitario} from ${insumos} where ${insumos.id} = ${linea.insumo_id})`
			})
			.where(eq(orden_entrega_lineas.id, linea.id));
	}
	const incompletas = lineas.filter((l) => l.cantidad_entregada < l.cantidad_preparada).length;
	await cambiarEstadoTx(
		tx,
		orden,
		{
			estado: 'entregada',
			recibio: datos.recibio,
			entregada_at: fechaDeEntrega(datos.entregada_at, orden.created_at ?? orden.fecha),
			entregada_por: actor.acceso.usuarioId,
			entrega_clave: datos.clave
		},
		'entrega_hecha',
		[`Recibió ${datos.recibio}`, resumenFaltantes(incompletas, 'con menos de lo preparado')]
			.filter(Boolean)
			.join('. '),
		actor
	);
	if (comprobantes.length) {
		await tx.insert(adjuntos).values(
			comprobantes.map((comprobante) => ({
				...comprobante,
				orden_entrega_id: orden.id,
				mime_type: 'image/webp'
			}))
		);
	}
	return true;
}

export async function anularOrdenTx(
	tx: Tx,
	{ id, motivo }: { id: number; motivo: string },
	actor: Actor & { puedeAnularEntregadas: boolean }
) {
	const orden = await bloquearOrdenTx(tx, id, 'anular', actor.acceso);
	if (orden.estado === 'entregada' && !actor.puedeAnularEntregadas) {
		error(403, 'No tenés permiso para anular una entrega ya hecha');
	}
	const neto =
		sql<number>`sum(case when ${movimientos_insumos.tipo} = 'consumo' then ${movimientos_insumos.cantidad} else -${movimientos_insumos.cantidad} end)`.mapWith(
			Number
		);
	const salidas = await tx
		.select({ insumo_id: movimientos_insumos.insumo_id, cantidad: neto })
		.from(movimientos_insumos)
		.where(and(eq(movimientos_insumos.orden_entrega_id, id)))
		.groupBy(movimientos_insumos.insumo_id)
		.orderBy(asc(movimientos_insumos.insumo_id));
	await moverTx(
		tx,
		orden,
		'ajuste_entrada',
		salidas.filter((salida) => salida.cantidad > 0),
		actor
	);
	await cambiarEstadoTx(tx, orden, { estado: 'anulada' }, 'anulacion', motivo, actor);
}
