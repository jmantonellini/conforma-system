import { error } from '@sveltejs/kit';
import { and, asc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { db } from '#lib/server/db/index.ts';
import {
	chequeras,
	cheques,
	contactos,
	ordenes_pago,
	proveedores
} from '#lib/server/db/schema/index.ts';
import { cuentaActiva } from './tesoreria.server';
import { formatearOrdenPago } from './tipos';

type Consulta = Tx | typeof db;

export const numeroCheque = (numero: string) => {
	const limpio = numero.replace(/^0+/, '');
	return /^\d{1,15}$/.test(limpio) ? Number(limpio) : null;
};

export async function numerosUsados(tx: Consulta, cuentaId: number) {
	const filas = await tx
		.select({ numero: cheques.numero })
		.from(cheques)
		.where(
			and(
				eq(cheques.tipo, 'propio'),
				eq(cheques.cuenta_id, cuentaId),
				eq(cheques.electronico, false),
				ne(cheques.estado, 'anulado')
			)
		);
	return new Set(filas.map((f) => numeroCheque(f.numero)).filter((n): n is number => n !== null));
}

export async function chequerasConUso(tx: Consulta, cuentaId: number, excluir: string[] = []) {
	const [lista, usados] = await Promise.all([
		tx
			.select()
			.from(chequeras)
			.where(eq(chequeras.cuenta_id, cuentaId))
			.orderBy(asc(chequeras.desde)),
		numerosUsados(tx, cuentaId)
	]);
	for (const numero of excluir) {
		const n = numeroCheque(numero);
		if (n !== null) usados.add(n);
	}
	return lista.map((chequera) => {
		const salteados = new Set(chequera.inutilizados);
		const libres: number[] = [];
		for (let n = chequera.desde; n <= chequera.hasta; n++) {
			if (!usados.has(n) && !salteados.has(n)) libres.push(n);
		}
		return {
			...chequera,
			total: chequera.hasta - chequera.desde + 1,
			libres: libres.length,
			proximo: libres[0] ?? null
		};
	});
}

export async function proximoCheque(tx: Consulta, cuentaId: number, excluir: string[] = []) {
	const lista = await chequerasConUso(tx, cuentaId, excluir);
	const proximo = lista.find((chequera) => chequera.proximo !== null)?.proximo;
	return proximo ? String(proximo) : null;
}

export async function chequePropioLibre(
	tx: Tx,
	cheque: { cuenta_id: number; numero: string; electronico: boolean },
	excluir?: number
) {
	const [repetido] = await tx
		.select({
			proveedor: contactos.razon_social,
			orden: ordenes_pago.numero,
			concepto: cheques.observaciones
		})
		.from(cheques)
		.leftJoin(ordenes_pago, eq(ordenes_pago.id, cheques.orden_pago_id))
		.leftJoin(proveedores, eq(proveedores.id, cheques.proveedor_id))
		.leftJoin(contactos, eq(contactos.id, proveedores.contacto_id))
		.where(
			and(
				eq(cheques.tipo, 'propio'),
				eq(cheques.cuenta_id, cheque.cuenta_id),
				eq(cheques.electronico, cheque.electronico),
				sql`ltrim(${cheques.numero}, '0') = ltrim(${cheque.numero}, '0')`,
				ne(cheques.estado, 'anulado'),
				excluir ? ne(cheques.id, excluir) : undefined
			)
		)
		.limit(1);
	if (repetido) {
		const donde = [
			repetido.orden && formatearOrdenPago(repetido.orden),
			repetido.proveedor ?? repetido.concepto
		]
			.filter(Boolean)
			.join(' · ');
		error(400, `El cheque N° ${cheque.numero} ya está usado${donde ? ` (${donde})` : ''}`);
	}
	if (cheque.electronico) return;
	const numero = numeroCheque(cheque.numero);
	if (numero === null) return;
	const [inutilizado] = await tx
		.select({ id: chequeras.id })
		.from(chequeras)
		.where(
			and(
				eq(chequeras.cuenta_id, cheque.cuenta_id),
				sql`${numero} = any(${chequeras.inutilizados})`
			)
		)
		.limit(1);
	if (inutilizado) error(400, `El cheque N° ${cheque.numero} está marcado como inutilizado`);
}

export async function crearChequeraTx(
	tx: Tx,
	data: { cuenta_id: number; desde: number; hasta: number },
	usuarioId: number
) {
	await cuentaActiva(tx, data.cuenta_id, { tipo: 'banco' });
	const [pisada] = await tx
		.select({ desde: chequeras.desde, hasta: chequeras.hasta })
		.from(chequeras)
		.where(
			and(
				eq(chequeras.cuenta_id, data.cuenta_id),
				lte(chequeras.desde, data.hasta),
				gte(chequeras.hasta, data.desde)
			)
		)
		.limit(1);
	if (pisada) {
		error(400, `Se superpone con la chequera del ${pisada.desde} al ${pisada.hasta}`);
	}
	await tx.insert(chequeras).values({ ...data, usuario_id: usuarioId });
}

export async function eliminarChequeraTx(tx: Consulta, id: number) {
	const [chequera] = await tx.delete(chequeras).where(eq(chequeras.id, id)).returning();
	if (!chequera) error(404, 'Chequera no encontrada');
	return chequera.cuenta_id;
}

export async function inutilizarChequeTx(
	tx: Tx,
	{
		chequera_id,
		numero,
		inutilizado
	}: { chequera_id: number; numero: number; inutilizado: boolean }
) {
	const [chequera] = await tx
		.select()
		.from(chequeras)
		.where(eq(chequeras.id, chequera_id))
		.for('update');
	if (!chequera) error(404, 'Chequera no encontrada');
	if (numero < chequera.desde || numero > chequera.hasta) {
		error(400, `El ${numero} no es de esta chequera (${chequera.desde} al ${chequera.hasta})`);
	}
	if (inutilizado && (await numerosUsados(tx, chequera.cuenta_id)).has(numero)) {
		error(400, `El cheque N° ${numero} ya está emitido: anulalo desde su pago`);
	}
	await tx
		.update(chequeras)
		.set({
			inutilizados: inutilizado
				? sql`array_append(array_remove(${chequeras.inutilizados}, ${numero}::bigint), ${numero}::bigint)`
				: sql`array_remove(${chequeras.inutilizados}, ${numero}::bigint)`
		})
		.where(eq(chequeras.id, chequera.id));
	return chequera.cuenta_id;
}
