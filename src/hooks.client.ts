import * as Sentry from '@sentry/sveltekit';
import {
	PUBLIC_SENTRY_DSN,
	PUBLIC_SENTRY_ENVIRONMENT,
	PUBLIC_SENTRY_RELEASE
} from '$app/env/public';
import { updated } from '$app/state';

const CLAVE_RECARGA = 'recarga-por-version';
const SERVIDOR_REINICIANDO = new Set([502, 503, 504]);

function recargar() {
	try {
		const ultima = Number(sessionStorage.getItem(CLAVE_RECARGA) ?? 0);
		if (Date.now() - ultima < 10_000) return false;
		sessionStorage.setItem(CLAVE_RECARGA, String(Date.now()));
	} catch {
		return false;
	}
	window.location.reload();
	return true;
}

window.addEventListener('vite:preloadError', (evento) => {
	if (recargar()) evento.preventDefault();
});

if (PUBLIC_SENTRY_DSN) {
	Sentry.init({
		dsn: PUBLIC_SENTRY_DSN,
		environment: PUBLIC_SENTRY_ENVIRONMENT ?? 'produccion',
		release: PUBLIC_SENTRY_RELEASE || undefined,
		ignoreErrors: [
			'ResizeObserver loop',
			'Failed to fetch dynamically imported module',
			'Importing a module script failed',
			'error loading dynamically imported module',
			'Load failed',
			'Failed to fetch',
			'NetworkError when attempting to fetch resource',
			'Sesión vencida'
		],
		beforeSend: (evento, { originalException }) => {
			const estado = (originalException as { status?: number } | null | undefined)?.status;
			return estado && SERVIDOR_REINICIANDO.has(estado) ? null : evento;
		},
		denyUrls: [/^chrome-extension:\/\//, /^moz-extension:\/\//, /^safari-web-extension:\/\//]
	});
}

export const handleError = Sentry.handleErrorWithSentry(async () => {
	if (await updated.check().catch(() => false)) recargar();
});
