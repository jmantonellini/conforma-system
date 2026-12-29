import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { command, form, query, requested } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { ImportarInsumosSchema, InsumoSchema, InsumoSchemaUpdate } from './insumos.schema';
import { hayInsumosConCodigo, importarInsumosTx, resolverFilas } from './importar.server';
import {
	actualizarInsumoTx,
	crearInsumoTx,
	desactivarInsumo,
	insumoPorId,
	listarInsumos,
	marcaCanonica,
	marcasYVariantes,
	movimientosInsumos,
	opcionesInsumos
} from './insumos.server';
import {
	categoriasInsumo,
	proveedoresActivos,
	resolverCatalogos,
	tiposInsumo,
	unidadesInsumo
} from './catalogos.server';
import {
	requireImportes,
	requirePermission,
	veImportesSesion
} from '#lib/server/auth/permissions.ts';
import { pendientesRecetaTx, registrarLoteConsumoTx } from './consumo.server';
import { registrarLoteIngresoTx } from './ingreso.server';

export const getInsumos = query(
	v.optional(
		v.object({
			search: v.optional(v.string()),
			tipo: v.optional(v.string()),
			categoriaId: v.optional(v.number()),
			marca: v.optional(v.string()),
			variante: v.optional(v.string()),
			sort: v.optional(v.picklist(['nombre', 'codigo', 'costo_unitario']), 'nombre'),
			direction: v.optional(v.picklist(['asc', 'desc']), 'asc'),
			page: v.optional(v.pipe(v.number(), v.toMinValue(1)), 1),
			limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
		}),
		{}
	),
	async (filtros) => listarInsumos(filtros, await veImportesSesion('insumos'))
);

export const getInsumosOpciones = query(async () =>
	opcionesInsumos(await veImportesSesion('insumos'))
);

export const getMovimientosInsumos = query(
	v.object({
		orden_id: v.optional(v.number()),
		insumo_id: v.optional(v.number()),
		limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
	}),
	async (filtros) => {
		await requirePermission('insumos', 'view');
		return movimientosInsumos(db, filtros);
	}
);

export const getPendientesReceta = query(
	v.pipe(v.number(), v.integer(), v.minValue(1)),
	async (ordenId) => {
		await requirePermission('insumos', 'view');
		await requirePermission('fabricacion', 'view');
		return db.transaction((tx) => pendientesRecetaTx(tx, ordenId));
	}
);

export const registrarLoteConsumo = command(
	v.object({
		empleado_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		orden_fabricacion_id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
		motivo: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500))),
		items: v.pipe(
			v.array(
				v.object({
					insumo_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
					cantidad: v.pipe(v.number(), v.minValue(0.000001, 'Las cantidades deben ser mayores a 0'))
				})
			),
			v.minLength(1, 'Agregá al menos un insumo')
		)
	}),
	async ({ empleado_id, orden_fabricacion_id, motivo, items }) => {
		const user = await requirePermission('insumos', 'edit');
		if (orden_fabricacion_id) await requirePermission('fabricacion', 'view');
		const motivoFinal =
			motivo || (orden_fabricacion_id ? `Preparación de OF-${orden_fabricacion_id}` : '');
		if (!motivoFinal) error(400, 'Indicá para qué se usan los insumos');

		const { loteId, cantidad } = await db.transaction((tx) =>
			registrarLoteConsumoTx(tx, {
				empleado_id,
				orden_fabricacion_id,
				motivo: motivoFinal,
				items,
				usuarioId: user.id
			})
		);

		requested(getInsumos, 1).refreshAll();
		getInsumosOpciones().refresh();
		getMovimientosInsumos({ limit: 100 }).refresh();
		if (orden_fabricacion_id) {
			getMovimientosInsumos({ orden_id: orden_fabricacion_id, limit: 100 }).refresh();
			getPendientesReceta(orden_fabricacion_id).refresh();
		}
		return { success: true, loteId, cantidad };
	}
);

export const registrarLoteIngreso = command(
	v.object({
		empleado_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		deposito_id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
		motivo: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Indicá de dónde viene la mercadería'),
			v.maxLength(500)
		),
		items: v.pipe(
			v.array(
				v.object({
					insumo_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
					presentacion_id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
					cantidad: v.pipe(v.number(), v.minValue(0.000001, 'Las cantidades deben ser mayores a 0'))
				})
			),
			v.minLength(1, 'Agregá al menos un insumo')
		)
	}),
	async ({ empleado_id, deposito_id, motivo, items }) => {
		const user = await requirePermission('insumos', 'edit');
		const { cantidad } = await db.transaction((tx) =>
			registrarLoteIngresoTx(tx, {
				empleado_id,
				deposito_id,
				motivo,
				items,
				usuarioId: user.id
			})
		);

		requested(getInsumos, 1).refreshAll();
		getInsumosOpciones().refresh();
		getMovimientosInsumos({ limit: 100 }).refresh();
		return { success: true, cantidad };
	}
);

export const getInsumoById = query(v.number(), async (id) => {
	await requirePermission('insumos', 'view');
	return insumoPorId(db, id, await veImportesSesion('insumos'));
});

export const crearInsumo = form(InsumoSchema, async (data) => {
	await requirePermission('insumos', 'create');
	const conImportes = await veImportesSesion('insumos');
	const catalogo = await resolverCatalogos(db, data.tipo, data.unidad);
	const marca = await marcaCanonica(data.marca);
	const insumo = await db.transaction((tx) =>
		crearInsumoTx(tx, { ...data, marca }, catalogo, conImportes)
	);
	getInsumos({}).refresh();
	getMarcasYVariantes().refresh();
	return { success: true, insumo };
});

export const actualizarInsumo = form(InsumoSchemaUpdate, async (data) => {
	await requirePermission('insumos', 'edit');
	const conImportes = await veImportesSesion('insumos');
	const catalogo = await resolverCatalogos(db, data.tipo, data.unidad);
	const insumo = await db.transaction((tx) => actualizarInsumoTx(tx, data, catalogo, conImportes));
	getInsumos({}).refresh();
	getMarcasYVariantes().refresh();
	return { success: true, insumo };
});

export const eliminarInsumo = command(v.number(), async (id) => {
	await requirePermission('insumos', 'delete');
	await desactivarInsumo(db, id);
	await requested(getInsumos, 5).refreshAll();
	return { success: true };
});

export const importarInsumos = command(ImportarInsumosSchema, async (filas) => {
	await requirePermission('insumos', 'create');
	await requireImportes('insumos');
	if (await hayInsumosConCodigo(filas.map((fila) => fila.codigo))) {
		await requirePermission('insumos', 'edit');
	}
	const resueltas = await resolverFilas(db, filas);
	await db.transaction((tx) => importarInsumosTx(tx, resueltas));
	getInsumos({}).refresh();
	getMarcasYVariantes().refresh();
	return { success: true, cantidad: filas.length };
});

export const getMarcasYVariantes = query(async () => {
	await requirePermission('insumos', 'view');
	return marcasYVariantes();
});

export const getTiposInsumo = query(async () => tiposInsumo(db));

export const getUnidadesInsumo = query(async () => unidadesInsumo(db));

export const getCategoriasInsumo = query(async () => categoriasInsumo(db));

export const obtenerProveedores = query(async () => proveedoresActivos(db));
