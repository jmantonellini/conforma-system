import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { command, query } from '$app/server';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	contactos,
	insumo_presentaciones,
	insumo_proveedores,
	proveedores
} from '#lib/server/db/schema/index.ts';
import { ocultar, puedeVerImportes, requirePermission } from '#lib/server/auth/permissions.ts';
import { MONEDAS } from '#lib/utils/moneda.ts';
import { asegurarPreferidoTx, bloquearInsumoTx, quitarPreferidoTx } from './proveedores.server';

const id = v.pipe(v.number(), v.integer(), v.minValue(1));

export const getProveedoresInsumo = query(id, async (insumoId) => {
	const user = await requirePermission('insumos', 'view');
	const conImportes = await puedeVerImportes(user, 'insumos');
	const filas = await db
		.select({
			id: insumo_proveedores.id,
			proveedor_id: insumo_proveedores.proveedor_id,
			nombre: contactos.razon_social,
			codigo_proveedor: insumo_proveedores.codigo_proveedor,
			presentacion_id: insumo_proveedores.presentacion_id,
			ultimo_precio: insumo_proveedores.ultimo_precio,
			moneda: insumo_proveedores.moneda,
			ultima_compra: insumo_proveedores.ultima_compra,
			preferido: insumo_proveedores.preferido
		})
		.from(insumo_proveedores)
		.innerJoin(proveedores, eq(proveedores.id, insumo_proveedores.proveedor_id))
		.innerJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(eq(insumo_proveedores.insumo_id, insumoId))
		.orderBy(desc(insumo_proveedores.preferido), asc(contactos.razon_social));
	return conImportes ? filas : filas.map((fila) => ocultar(fila, ['ultimo_precio']));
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
	async ({ id: filaId, insumo_id, ultimo_precio, moneda, preferido, ...datos }) => {
		const user = await requirePermission('insumos', 'edit');
		const conImportes = await puedeVerImportes(user, 'insumos');
		await db.transaction(async (tx) => {
			if (!(await bloquearInsumoTx(tx, insumo_id))) error(404, 'Insumo no encontrado');
			const [proveedor] = await tx
				.select({ id: proveedores.id })
				.from(proveedores)
				.where(eq(proveedores.id, datos.proveedor_id))
				.limit(1);
			if (!proveedor) error(404, 'Proveedor no encontrado');
			const [repetido] = await tx
				.select({ id: insumo_proveedores.id })
				.from(insumo_proveedores)
				.where(
					and(
						eq(insumo_proveedores.insumo_id, insumo_id),
						eq(insumo_proveedores.proveedor_id, datos.proveedor_id),
						filaId ? ne(insumo_proveedores.id, filaId) : undefined
					)
				)
				.limit(1);
			if (repetido) error(400, 'Ese proveedor ya está cargado en este insumo');
			if (datos.presentacion_id) {
				const [presentacion] = await tx
					.select({ id: insumo_presentaciones.id })
					.from(insumo_presentaciones)
					.where(
						and(
							eq(insumo_presentaciones.id, datos.presentacion_id),
							eq(insumo_presentaciones.insumo_id, insumo_id)
						)
					)
					.limit(1);
				if (!presentacion) error(400, 'Elegí una presentación de este insumo');
			}
			if (preferido) await quitarPreferidoTx(tx, insumo_id);
			const valores = {
				proveedor_id: datos.proveedor_id,
				codigo_proveedor: datos.codigo_proveedor || null,
				presentacion_id: datos.presentacion_id ?? null,
				...(conImportes ? { ultimo_precio: ultimo_precio || null, moneda } : {}),
				...(preferido ? { preferido } : {})
			};
			if (filaId) {
				const [guardada] = await tx
					.update(insumo_proveedores)
					.set(valores)
					.where(
						and(eq(insumo_proveedores.id, filaId), eq(insumo_proveedores.insumo_id, insumo_id))
					)
					.returning({ id: insumo_proveedores.id });
				if (!guardada) error(404, 'El proveedor ya no está cargado en este insumo');
			} else {
				await tx.insert(insumo_proveedores).values({ ...valores, insumo_id });
			}
			await asegurarPreferidoTx(tx, insumo_id);
		});
		getProveedoresInsumo(insumo_id).refresh();
		return { success: true };
	}
);

export const quitarProveedorInsumo = command(id, async (filaId) => {
	await requirePermission('insumos', 'edit');
	const insumoId = await db.transaction(async (tx) => {
		const [quitada] = await tx
			.delete(insumo_proveedores)
			.where(eq(insumo_proveedores.id, filaId))
			.returning({ insumo_id: insumo_proveedores.insumo_id });
		if (!quitada) error(404, 'El proveedor ya no está cargado en este insumo');
		await bloquearInsumoTx(tx, quitada.insumo_id);
		await asegurarPreferidoTx(tx, quitada.insumo_id);
		return quitada.insumo_id;
	});
	getProveedoresInsumo(insumoId).refresh();
	return { success: true };
});
