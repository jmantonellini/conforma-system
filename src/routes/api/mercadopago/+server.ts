import { MP_WEBHOOK_SECRET } from '$app/env/private';
import { firmaWebhookValida } from '#lib/server/integraciones/mercadopago.ts';
import {
	registrarCobro,
	sincronizarSuscripcionMP
} from '#lib/modulos/suscripcion/suscripcion.server.ts';
import type { RequestHandler } from './$types';

type Aviso = { type?: string; topic?: string; action?: string; data?: { id?: string | number } };

export const POST: RequestHandler = async ({ request, url }) => {
	const texto = await request.text();
	let aviso: Aviso;
	try {
		aviso = texto ? JSON.parse(texto) : {};
	} catch {
		return new Response('Cuerpo inválido', { status: 400 });
	}

	const dataId =
		url.searchParams.get('data.id') ??
		url.searchParams.get('id') ??
		(aviso.data?.id != null ? String(aviso.data.id) : null);
	const tipo =
		aviso.type ?? aviso.topic ?? url.searchParams.get('type') ?? url.searchParams.get('topic');

	if (!MP_WEBHOOK_SECRET) {
		console.error('[mercadopago] Falta MP_WEBHOOK_SECRET; aviso rechazado');
		return new Response('No configurado', { status: 503 });
	}
	const valida = firmaWebhookValida({
		firma: request.headers.get('x-signature'),
		requestId: request.headers.get('x-request-id'),
		dataId,
		secreto: MP_WEBHOOK_SECRET
	});
	if (!valida) {
		console.warn(`[mercadopago] Firma inválida (${tipo} ${dataId})`);
		return new Response('Firma inválida', { status: 401 });
	}
	if (!dataId) return new Response('Sin id', { status: 200 });

	try {
		if (tipo === 'subscription_preapproval') await sincronizarSuscripcionMP(dataId);
		else if (tipo === 'subscription_authorized_payment') await registrarCobro(dataId);
		else console.info(`[mercadopago] Aviso ignorado: ${tipo} ${dataId}`);
	} catch (causa) {
		console.error(`[mercadopago] No se pudo procesar ${tipo} ${dataId}:`, causa);
		return new Response('Error', { status: 500 });
	}
	return new Response('OK', { status: 200 });
};
