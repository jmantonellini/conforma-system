import { createHmac, timingSafeEqual } from 'node:crypto';
import { MP_ACCESS_TOKEN, MP_API_URL } from '$app/env/private';

export class MercadoPagoError extends Error {
	constructor(
		message: string,
		readonly status?: number
	) {
		super(message);
		this.name = 'MercadoPagoError';
	}
}

export type SuscripcionMP = {
	id: string;
	status: string;
	init_point?: string;
	external_reference?: string;
	payer_email?: string;
	next_payment_date?: string | null;
	auto_recurring?: { transaction_amount?: number; currency_id?: string };
};

export type CobroMP = {
	id: number;
	preapproval_id: string;
	status: string;
	transaction_amount: number;
	debit_date?: string | null;
	date_created?: string | null;
	payment?: { id?: number | null; status?: string | null } | null;
};

export const mercadoPagoConfigurado = () => Boolean(MP_ACCESS_TOKEN);

async function pedir<T>(
	metodo: 'GET' | 'POST' | 'PUT',
	ruta: string,
	cuerpo?: unknown
): Promise<T> {
	if (!MP_ACCESS_TOKEN) throw new MercadoPagoError('Falta configurar Mercado Pago');
	const base = (MP_API_URL || 'https://api.mercadopago.com').replace(/\/$/, '');
	const respuesta = await fetch(`${base}${ruta}`, {
		method: metodo,
		headers: {
			Authorization: `Bearer ${MP_ACCESS_TOKEN}`,
			'Content-Type': 'application/json',
			...(metodo === 'POST' && { 'X-Idempotency-Key': crypto.randomUUID() })
		},
		body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
		signal: AbortSignal.timeout(15_000)
	});
	const texto = await respuesta.text();
	const datos = texto ? JSON.parse(texto) : null;
	if (!respuesta.ok) {
		const detalle = datos?.message ?? datos?.error ?? texto.slice(0, 200);
		throw new MercadoPagoError(
			`Mercado Pago respondió ${respuesta.status}: ${detalle}`,
			respuesta.status
		);
	}
	return datos as T;
}

export const crearSuscripcionMP = (datos: {
	motivo: string;
	referencia: string;
	email: string;
	monto: number;
	volverA: string;
}) =>
	pedir<SuscripcionMP>('POST', '/preapproval', {
		reason: datos.motivo,
		external_reference: datos.referencia,
		payer_email: datos.email,
		back_url: datos.volverA,
		status: 'pending',
		auto_recurring: {
			frequency: 1,
			frequency_type: 'months',
			transaction_amount: datos.monto,
			currency_id: 'ARS'
		}
	});

export const obtenerSuscripcionMP = (id: string) =>
	pedir<SuscripcionMP>('GET', `/preapproval/${encodeURIComponent(id)}`);

export const actualizarSuscripcionMP = (
	id: string,
	cambios: { status?: 'canceled' | 'paused'; transaction_amount?: number }
) =>
	pedir<SuscripcionMP>('PUT', `/preapproval/${encodeURIComponent(id)}`, {
		...(cambios.status && { status: cambios.status }),
		...(cambios.transaction_amount !== undefined && {
			auto_recurring: {
				transaction_amount: cambios.transaction_amount,
				currency_id: 'ARS'
			}
		})
	});

export const obtenerCobroMP = (id: string | number) =>
	pedir<CobroMP>('GET', `/authorized_payments/${encodeURIComponent(String(id))}`);

export function firmaWebhookValida(
	datos: {
		firma: string | null;
		requestId: string | null;
		dataId: string | null;
		secreto: string;
	},
	tolerancia?: { ahora: number; segundos: number }
) {
	if (!datos.firma) return false;
	const partes = new Map(
		datos.firma.split(',').map((parte) => {
			const corte = parte.indexOf('=');
			return [parte.slice(0, corte).trim().toLowerCase(), parte.slice(corte + 1).trim()];
		})
	);
	const ts = partes.get('ts');
	const hash = partes.get('v1');
	if (!ts || !/^\d+$/.test(ts) || !hash) return false;
	if (tolerancia && Math.abs(tolerancia.ahora - Number(ts) * 1000) / 1000 > tolerancia.segundos)
		return false;
	const dataId = datos.dataId?.trim();
	const requestId = datos.requestId?.trim();
	const manifiesto =
		[dataId && `id:${dataId}`, requestId && `request-id:${requestId}`, `ts:${ts}`]
			.filter(Boolean)
			.join(';') + ';';
	const calculado = Buffer.from(
		createHmac('sha256', datos.secreto).update(manifiesto).digest('hex')
	);
	const recibido = Buffer.from(hash.toLowerCase());
	return calculado.length === recibido.length && timingSafeEqual(calculado, recibido);
}
