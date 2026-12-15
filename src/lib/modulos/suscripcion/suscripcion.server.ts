import { error } from '@sveltejs/kit';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { comoSistema } from '#lib/server/db/contexto.ts';
import { cobros_suscripcion, empresas, suscripciones } from '#lib/server/db/schema/index.ts';
import {
	actualizarSuscripcionMP,
	crearSuscripcionMP,
	obtenerCobroMP,
	obtenerSuscripcionMP,
	type SuscripcionMP
} from '#lib/server/integraciones/mercadopago.ts';
import { ESTADO_POR_MP, pagadoHastaTrasCobro } from './reglas';

const fechaMP = (valor: string | null | undefined) => (valor ? new Date(valor) : null);

export const referenciaEmpresa = (empresaId: number) => `empresa:${empresaId}`;

export function obtenerSuscripcion(empresaId: number) {
	return comoSistema(async () => {
		const [fila] = await db
			.select({
				suscripcion: suscripciones,
				facturacion: empresas.facturacion,
				razon_social: empresas.razon_social,
				email_empresa: empresas.email
			})
			.from(empresas)
			.leftJoin(suscripciones, eq(suscripciones.empresa_id, empresas.id))
			.where(eq(empresas.id, empresaId));
		if (!fila) error(404, 'Empresa no encontrada');
		const cobros = fila.suscripcion
			? await db
					.select()
					.from(cobros_suscripcion)
					.where(eq(cobros_suscripcion.suscripcion_id, fila.suscripcion.id))
					.orderBy(desc(cobros_suscripcion.created_at))
					.limit(12)
			: [];
		return { ...fila, cobros };
	});
}

async function guardarEstadoMP(mp: SuscripcionMP) {
	const [actualizada] = await comoSistema(() =>
		db
			.update(suscripciones)
			.set({
				mp_estado: mp.status,
				estado: ESTADO_POR_MP[mp.status] ?? sql`${suscripciones.estado}`,
				mp_proximo_cobro: fechaMP(mp.next_payment_date),
				sincronizada_at: new Date(),
				updated_at: new Date()
			})
			.where(eq(suscripciones.mp_preapproval_id, mp.id))
			.returning({ id: suscripciones.id, empresa_id: suscripciones.empresa_id })
	);
	return actualizada ?? null;
}

export async function sincronizarSuscripcionMP(preapprovalId: string) {
	const mp = await obtenerSuscripcionMP(preapprovalId);
	const actualizada = await guardarEstadoMP(mp);
	if (!actualizada) {
		console.warn(`[mercadopago] Suscripción ${preapprovalId} sin empresa asociada`);
	}
	return actualizada;
}

export async function iniciarSuscripcion(empresaId: number, email: string, volverA: string) {
	const { suscripcion, facturacion, razon_social } = await obtenerSuscripcion(empresaId);
	if (facturacion === 'exenta' || !suscripcion) error(400, 'Esta empresa no paga suscripción');

	if (
		suscripcion.mp_preapproval_id &&
		suscripcion.mp_estado !== 'cancelled' &&
		suscripcion.mp_estado !== 'canceled'
	) {
		const mp = await obtenerSuscripcionMP(suscripcion.mp_preapproval_id);
		await guardarEstadoMP(mp);
		if (mp.status === 'authorized') error(400, 'La suscripción ya está activa');
		if (mp.status === 'pending' && mp.init_point && suscripcion.email_pagador === email) {
			return mp.init_point;
		}
		if (mp.status === 'pending' || mp.status === 'paused') {
			await actualizarSuscripcionMP(mp.id, { status: 'canceled' });
		}
	}

	const mp = await crearSuscripcionMP({
		motivo: `Suscripción mensual · ${razon_social}`,
		referencia: referenciaEmpresa(empresaId),
		email,
		monto: suscripcion.precio_mensual,
		volverA
	});
	if (!mp.init_point) error(502, 'Mercado Pago no devolvió el link de pago');
	await comoSistema(() =>
		db
			.update(suscripciones)
			.set({
				mp_preapproval_id: mp.id,
				mp_estado: mp.status,
				estado: ESTADO_POR_MP[mp.status] ?? 'pendiente',
				email_pagador: email,
				mp_proximo_cobro: fechaMP(mp.next_payment_date),
				sincronizada_at: new Date(),
				updated_at: new Date()
			})
			.where(eq(suscripciones.id, suscripcion.id))
	);
	return mp.init_point;
}

export async function cancelarSuscripcion(empresaId: number) {
	const { suscripcion } = await obtenerSuscripcion(empresaId);
	if (!suscripcion?.mp_preapproval_id) error(400, 'No hay una suscripción para cancelar');
	const mp = await actualizarSuscripcionMP(suscripcion.mp_preapproval_id, { status: 'canceled' });
	await guardarEstadoMP({ ...mp, id: suscripcion.mp_preapproval_id });
}

export async function cambiarPrecio(empresaId: number, precio: number) {
	const { suscripcion } = await obtenerSuscripcion(empresaId);
	if (!suscripcion || suscripcion.precio_mensual === precio) return;
	if (
		suscripcion.mp_preapproval_id &&
		(suscripcion.mp_estado === 'authorized' || suscripcion.mp_estado === 'paused')
	) {
		await actualizarSuscripcionMP(suscripcion.mp_preapproval_id, { transaction_amount: precio });
	}
	await comoSistema(() =>
		db
			.update(suscripciones)
			.set({ precio_mensual: precio, updated_at: new Date() })
			.where(eq(suscripciones.id, suscripcion.id))
	);
}

export async function registrarCobro(cobroId: string | number) {
	const cobro = await obtenerCobroMP(cobroId);
	return comoSistema(() =>
		db.transaction(async (tx) => {
			const [suscripcion] = await tx
				.select()
				.from(suscripciones)
				.where(eq(suscripciones.mp_preapproval_id, cobro.preapproval_id))
				.for('update');
			if (!suscripcion) {
				console.warn(`[mercadopago] Cobro ${cobro.id} de una suscripción desconocida`);
				return null;
			}
			const datos = {
				suscripcion_id: suscripcion.id,
				mp_pago_id: cobro.payment?.id ?? null,
				estado: cobro.status,
				estado_pago: cobro.payment?.status ?? null,
				monto: cobro.transaction_amount,
				fecha_debito: fechaMP(cobro.debit_date ?? cobro.date_created),
				updated_at: new Date()
			};
			const [registrado] = await tx
				.insert(cobros_suscripcion)
				.values({ mp_cobro_id: Number(cobro.id), ...datos })
				.onConflictDoUpdate({ target: cobros_suscripcion.mp_cobro_id, set: datos })
				.returning();

			if (cobro.payment?.status !== 'approved') return registrado;
			const [acreditado] = await tx
				.update(cobros_suscripcion)
				.set({ meses_acreditados: 1 })
				.where(
					and(eq(cobros_suscripcion.id, registrado.id), eq(cobros_suscripcion.meses_acreditados, 0))
				)
				.returning({ id: cobros_suscripcion.id });
			if (!acreditado) return registrado;
			await tx
				.update(suscripciones)
				.set({ pagado_hasta: pagadoHastaTrasCobro(suscripcion), updated_at: new Date() })
				.where(eq(suscripciones.id, suscripcion.id));
			console.info(
				`[mercadopago] Cobro ${cobro.id} acreditado a la empresa ${suscripcion.empresa_id}`
			);
			return registrado;
		})
	);
}
