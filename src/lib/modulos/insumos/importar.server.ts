import { eq, inArray } from 'drizzle-orm';
import type * as v from 'valibot';
import { db, type Tx } from '#lib/server/db/index.ts';
import { insumos } from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { resolverImportacion } from './catalogos.server';
import type { ImportarInsumosSchema } from './insumos.schema';
import { marcaCanonica } from './insumos.server';
import { costoConFlete } from './presentaciones';
import { asignarProveedorHabitualTx } from './proveedores.server';
import { verificarUnidadDeGrupo } from './reposicion.server';

export type FilaImportada = v.InferOutput<typeof ImportarInsumosSchema>[number] & {
	tipo_id?: number;
	unidad_id?: number;
};

export async function hayInsumosConCodigo(codigos: string[], ejecutor: Tx | typeof db = db) {
	const [existente] = await ejecutor
		.select({ id: insumos.id })
		.from(insumos)
		.where(inArray(insumos.codigo, codigos))
		.limit(1);
	return Boolean(existente);
}

export async function resolverFilas(
	ejecutor: Ejecutor,
	filas: v.InferOutput<typeof ImportarInsumosSchema>
) {
	const resueltas: FilaImportada[] = [];
	for (const fila of filas) {
		const catalogo = await resolverImportacion(ejecutor, fila);
		await verificarUnidadDeGrupo({ codigo: fila.codigo }, catalogo.unidad_id, ejecutor);
		resueltas.push({ ...fila, ...catalogo });
	}
	return resueltas;
}

export async function importarInsumosTx(tx: Tx, filas: FilaImportada[]) {
	for (const fila of filas) {
		const [actual] = await tx
			.select({ flete_porcentaje: insumos.flete_porcentaje, activo: insumos.activo })
			.from(insumos)
			.where(eq(insumos.codigo, fila.codigo))
			.for('update');
		const flete_porcentaje = fila.flete_porcentaje ?? actual?.flete_porcentaje ?? 0;
		const valores = {
			nombre: fila.nombre,
			marca: await marcaCanonica(fila.marca, tx),
			variante: fila.variante,
			tipo_id: fila.tipo_id,
			unidad_id: fila.unidad_id,
			categoria_id: fila.categoria_id,
			costo_unitario: costoConFlete(fila.costo_unitario, flete_porcentaje),
			flete_porcentaje,
			observaciones: fila.observaciones,
			activo: fila.activo ?? actual?.activo ?? true,
			updated_at: new Date()
		};
		const [insumo] = await tx
			.insert(insumos)
			.values({ ...valores, codigo: fila.codigo, created_at: new Date() })
			.onConflictDoUpdate({ target: [insumos.empresa_id, insumos.codigo], set: valores })
			.returning({ id: insumos.id });
		if (fila.proveedor_id) await asignarProveedorHabitualTx(tx, insumo.id, fila.proveedor_id);
	}
}
