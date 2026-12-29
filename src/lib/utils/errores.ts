import * as Sentry from '@sentry/sveltekit';

const ERRORES_DE_PROGRAMACION = [TypeError, ReferenceError, RangeError, SyntaxError];
const SIN_CONEXION = /failed to fetch|load failed|networkerror/i;

export function mensajeError(error: unknown, alternativo = 'Ocurrió un error inesperado') {
	if (error instanceof TypeError && SIN_CONEXION.test(error.message)) {
		return 'No hay conexión con el servidor. Revisá la conexión y volvé a intentar.';
	}
	if (ERRORES_DE_PROGRAMACION.some((tipo) => error instanceof tipo)) {
		Sentry.captureException(error);
		return alternativo;
	}
	if (error && typeof error === 'object') {
		const { body, message } = error as { body?: { message?: unknown }; message?: unknown };
		if (typeof body?.message === 'string') return body.message;
		if (typeof message === 'string' && message) return message;
	}
	return alternativo;
}

export function mensajeServidor(error: unknown, alternativo: string) {
	return (error as { body?: { message?: string } }).body?.message ?? alternativo;
}
