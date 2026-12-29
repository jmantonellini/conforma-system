import * as v from 'valibot';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
import {
	guardarProveedorInsumoTx,
	proveedoresDeInsumo,
	quitarProveedorInsumoTx
} from './proveedores.server';

const id = v.pipe(v.number(), v.integer(), v.minValue(1));

export const getProveedoresInsumo = query(id, async (insumoId) => {
	const user = await requirePermission('insumos', 'view');
	const conImportes = await puedeVerImportes(user, 'insumos');
	return proveedoresDeInsumo(db, insumoId, conImportes);
});

export const guardarProveedorInsumo = command(
	v.object({
		id: v.optional(id),
		insumo_id: id,
		proveedor_id: v.pipe(v.number('Elegí el proveedor'), v.integer(), v.minValue(1)),
		codigo_proveedor: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(60)), ''),
		presentacion_id: v.optional(v.nullable(id)),
		ultimo_precio: v.optional(
			v.nullable(v.pipe(v.number(), v.minValue(0, 'El precio no puede ser negativo')))
		),
		moneda: v.optional(v.picklist(MONEDAS), 'ARS'),
		preferido: v.optional(v.boolean(), false)
	}),
	async (datos) => {
		const user = await requirePermission('insumos', 'edit');
		const conImportes = await puedeVerImportes(user, 'insumos');
		await db.transaction((tx) => guardarProveedorInsumoTx(tx, datos, conImportes));
		getProveedoresInsumo(datos.insumo_id).refresh();
		return { success: true };
	}
);

export const quitarProveedorInsumo = command(id, async (filaId) => {
	await requirePermission('insumos', 'edit');
	const insumoId = await db.transaction((tx) => quitarProveedorInsumoTx(tx, filaId));
	getProveedoresInsumo(insumoId).refresh();
	return { success: true };
});
