import { error } from '@sveltejs/kit';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import { db } from '#lib/server/db/index.ts';
import {
	chequeras,
	cheques,
	contactos,
	ordenes_pago,
	proveedores
} from '#lib/server/db/schema/index.ts';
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
