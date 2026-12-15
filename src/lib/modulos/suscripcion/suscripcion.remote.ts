import { error } from '@sveltejs/kit';
import * as v from 'valibot';
import { command, getRequestEvent, query } from '$app/server';
import { accesoDe, tienePermiso, usuarioDeSesion } from '#lib/server/auth/permissions.ts';
import { mercadoPagoConfigurado } from '#lib/server/integraciones/mercadopago.ts';
import { Paths } from '#lib/tipos.ts';
import {
	cancelarSuscripcion,
	iniciarSuscripcion,
	obtenerSuscripcion,
	sincronizarSuscripcionMP
} from './suscripcion.server';

const SINCRONIZAR_CADA_MS = 60_000;

async function usuarioActual() {
	const usuario = await usuarioDeSesion();
	if (!usuario) error(401, 'No autorizado');
	return usuario;
}

async function administrador() {
	const usuario = await usuarioActual();
	if (!(await tienePermiso(usuario, 'configuracion', 'edit'))) {
		error(403, 'Solo un administrador puede gestionar la suscripción');
	}
	return usuario;
}

function direccionDeVuelta() {
	const { request, url } = getRequestEvent();
	const host = request.headers.get('host') ?? url.host;
	const local = /(^|\.)localhost(:\d+)?$/.test(host);
	return `${local ? 'http' : 'https'}://${host}${Paths.SUSCRIPCION}`;
}

export const getMiSuscripcion = query(async () => {
	const usuario = await usuarioActual();
	let datos = await obtenerSuscripcion(usuario.empresa_id);
	const { suscripcion } = datos;
	const vencida =
		!suscripcion?.sincronizada_at ||
		Date.now() - suscripcion.sincronizada_at.getTime() > SINCRONIZAR_CADA_MS;
	if (suscripcion?.mp_preapproval_id && vencida && mercadoPagoConfigurado()) {
		try {
			await sincronizarSuscripcionMP(suscripcion.mp_preapproval_id);
			datos = await obtenerSuscripcion(usuario.empresa_id);
		} catch (causa) {
			console.warn('[mercadopago] No se pudo sincronizar la suscripción:', causa);
		}
	}
	const actual = datos.suscripcion;
	return {
		facturacion: datos.facturacion,
		acceso: accesoDe({
			facturacion: datos.facturacion,
			suscripcion: actual
				? {
						estado: actual.estado,
						prueba_hasta: actual.prueba_hasta,
						pagado_hasta: actual.pagado_hasta
					}
				: null
		}),
		suscripcion: actual
			? {
					estado: actual.estado,
					precio_mensual: actual.precio_mensual,
					prueba_hasta: actual.prueba_hasta,
					pagado_hasta: actual.pagado_hasta,
					proximo_cobro: actual.mp_proximo_cobro,
					email_pagador: actual.email_pagador,
					conectada: Boolean(actual.mp_preapproval_id)
				}
			: null,
		cobros: datos.cobros.map((cobro) => ({
			id: cobro.id,
			fecha: cobro.fecha_debito ?? cobro.created_at,
			monto: cobro.monto,
			estado: cobro.estado,
			estado_pago: cobro.estado_pago
		})),
		emailSugerido: actual?.email_pagador ?? datos.email_empresa ?? '',
		puedeGestionar: await tienePermiso(usuario, 'configuracion', 'edit'),
		mercadoPagoListo: mercadoPagoConfigurado()
	};
});

export const suscribirme = command(
	v.object({ email: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.email('Email inválido')) }),
	async ({ email }) => {
		const usuario = await administrador();
		if (!mercadoPagoConfigurado()) error(503, 'Los pagos todavía no están habilitados');
		const enlace = await iniciarSuscripcion(usuario.empresa_id, email, direccionDeVuelta());
		getMiSuscripcion().refresh();
		return enlace;
	}
);

export const cancelarMiSuscripcion = command(async () => {
	const usuario = await administrador();
	await cancelarSuscripcion(usuario.empresa_id);
	getMiSuscripcion().refresh();
});
