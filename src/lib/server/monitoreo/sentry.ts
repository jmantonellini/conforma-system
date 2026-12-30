import * as Sentry from '@sentry/sveltekit';
import { SENTRY_DSN, SENTRY_ENVIRONMENT, SENTRY_RELEASE } from '$app/env/private';

export function causaRaiz(error: unknown): Record<string, unknown> {
	let actual = error;
	const vistos = new Set<object>();

	while (actual && typeof actual === 'object' && 'cause' in actual) {
		if (vistos.has(actual)) break;
		vistos.add(actual);
		const causa = actual.cause;
		if (!causa || typeof causa !== 'object') break;
		actual = causa;
	}

	return actual && typeof actual === 'object'
		? (actual as Record<string, unknown>)
		: { message: String(actual) };
}

function texto(valor: unknown) {
	return typeof valor === 'string' && valor ? valor : undefined;
}

function agruparErrorDeBase(evento: Sentry.ErrorEvent, error: unknown) {
	const causa = causaRaiz(error);
	const codigo = texto(causa.code);
	if (!codigo || !/^[0-9A-Z]{5}$/.test(codigo)) return evento;

	const tabla = texto(causa.table);
	const restriccion = texto(causa.constraint) ?? texto(causa.column);
	const origen = texto(evento.tags?.remota) ?? evento.transaction ?? '';

	evento.tags = {
		...evento.tags,
		postgres: codigo,
		...(tabla ? { tabla } : {}),
		...(restriccion ? { restriccion } : {})
	};
	evento.fingerprint = ['postgres', codigo, tabla ?? '', restriccion ?? '', origen];
	return evento;
}

const sinParametros = (mensaje: string) =>
	mensaje.replace(/(Failed query:[\s\S]*?)\nparams:[\s\S]*$/, '$1');

export function quitarParametros(evento: Sentry.ErrorEvent) {
	if (evento.request) delete evento.request.data;
	if (evento.message) evento.message = sinParametros(evento.message);
	for (const excepcion of evento.exception?.values ?? []) {
		if (excepcion.value) excepcion.value = sinParametros(excepcion.value);
	}
	for (const miga of evento.breadcrumbs ?? []) {
		if (!miga.message) continue;
		const mensaje = sinParametros(miga.message);
		if (mensaje === miga.message) continue;
		miga.message = mensaje;
		delete miga.data;
	}
	return evento;
}

export function iniciarMonitoreo() {
	if (!SENTRY_DSN) return;
	Sentry.init({
		dsn: SENTRY_DSN,
		environment: SENTRY_ENVIRONMENT ?? 'produccion',
		release: SENTRY_RELEASE || undefined,
		beforeSend: (evento, pista) =>
			quitarParametros(agruparErrorDeBase(evento, pista.originalException))
	});
}
