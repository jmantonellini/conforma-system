import { command, query } from '$app/server';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.ts';
import {
	ocultar,
	puedeVerImportes,
	requireImportes,
	requirePermission,
	tienePermiso
} from '#lib/server/auth/permissions.ts';
import { direction } from '#lib/server/listados.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import { listarOrdenesCompra, obtenerOrdenCompra } from './compras.server';
import { insumosCompra, ordenesDeProveedor, proveedoresCompra } from './consultas.server';
import { ENTREGAS_COMPRA, ESTADOS_ORDEN_COMPRA, ORDEN_ORDENES_COMPRA } from './tipos';

import { ACCIONES_ORDEN_COMPRA, OrdenSchema, RecepcionCompraSchema } from './compras.schema';
import {
	cambiarEstadoOrdenCompraTx,
	eliminarOrdenCompraTx,
	guardarOrdenCompraTx
} from './ordenes.server';
import { registrarRecepcionTx } from './recepcion.server';
const id = v.pipe(v.number(), v.integer(), v.minValue(1));

export const getOrdenesCompra = query(
	v.object({
		search: v.optional(v.string()),
		estados: v.optional(v.array(v.picklist(ESTADOS_ORDEN_COMPRA))),
		responsables: v.optional(v.array(id)),
		sinResponsable: v.optional(v.boolean()),
		entrega: v.optional(v.picklist(ENTREGAS_COMPRA)),
		monedas: v.optional(v.array(v.picklist(MONEDAS))),
		fecha: v.optional(v.string()),
		sort: v.optional(v.picklist(ORDEN_ORDENES_COMPRA)),
		direction,
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
	}),
	async (filtros) => {
		const user = await requirePermission('compras', 'view');
		const veImportes = await puedeVerImportes(user, 'compras');
		const resultado = await listarOrdenesCompra({
			...filtros,
			sort: !veImportes && filtros.sort === 'total' ? undefined : filtros.sort
		});
		if (veImportes) return resultado;
		return {
			...resultado,
			totales: resultado.totales.map((fila) => ({ ...fila, importe: 0 })),
			data: resultado.data.map((orden) => ({ ...orden, total: 0, recibido: 0 }))
		};
	}
);

export const getOrdenCompra = query(id, async (ordenId) => {
	const user = await requirePermission('compras', 'view');
	const orden = await obtenerOrdenCompra(ordenId);
	const [veImportes, veFinanzas] = await Promise.all([
		puedeVerImportes(user, 'compras'),
		tienePermiso(user, 'finanzas', 'view')
	]);
	return {
		...(veImportes ? orden : { ...orden, total: 0 }),
		lineas: veImportes ? orden.lineas : orden.lineas.map((l) => ocultar(l, ['precio_unitario'])),
		comprobantes: veFinanzas ? orden.comprobantes : [],
		veImportes
	};
});

export const getProveedoresCompra = query(
	v.object({ busqueda: v.optional(v.string(), ''), incluir: v.optional(v.number()) }),
	async (filtro) => {
		await requirePermission('compras', 'view');
		return proveedoresCompra(filtro);
	}
);

export const buscarInsumosCompra = query(
	v.object({ busqueda: v.optional(v.string(), ''), proveedor_id: v.optional(v.number()) }),
	async (filtro) => {
		const user = await requirePermission('compras', 'view');
		const veImportes = await puedeVerImportes(user, 'compras');
		return insumosCompra(filtro, veImportes);
	}
);

export const guardarOrdenCompra = command(OrdenSchema, async (data) => {
	const user = await requirePermission('compras', data.id ? 'edit' : 'create');
	const veImportes = await puedeVerImportes(user, 'compras');
	const dolar = veImportes || data.moneda === 'USD' ? null : await dolarBNA();

	const ordenId = await db.transaction((tx) =>
		guardarOrdenCompraTx(tx, data, { usuarioId: user.id, veImportes, dolarVenta: dolar?.venta })
	);

	if (data.id) await getOrdenCompra(ordenId).refresh();
	return { id: ordenId };
});

export const cambiarEstadoOrdenCompra = command(
	v.object({ id, accion: v.picklist(ACCIONES_ORDEN_COMPRA) }),
	async ({ id: ordenId, accion }) => {
		await requirePermission('compras', 'edit');
		await db.transaction((tx) => cambiarEstadoOrdenCompraTx(tx, ordenId, accion));
		await getOrdenCompra(ordenId).refresh();
	}
);

export const eliminarOrdenCompra = command(id, async (ordenId) => {
	await requirePermission('compras', 'delete');
	await db.transaction((tx) => eliminarOrdenCompraTx(tx, ordenId));
});

export const registrarRecepcion = command(RecepcionCompraSchema, async (data) => {
	const user = await requirePermission('compras', 'edit');
	if (data.actualizar_costos) await requireImportes('compras');
	await db.transaction((tx) => registrarRecepcionTx(tx, data, user.id));
	await getOrdenCompra(data.orden_id).refresh();
});

export const getOrdenesCompraProveedor = query(
	v.object({ proveedor_id: id, incluir: v.optional(v.number()) }),
	async (filtro) => {
		await requirePermission('finanzas', 'view');
		return ordenesDeProveedor(filtro);
	}
);
