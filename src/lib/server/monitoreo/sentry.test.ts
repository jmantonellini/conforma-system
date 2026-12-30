import { DrizzleQueryError } from 'drizzle-orm/errors';
import type { ErrorEvent } from '@sentry/sveltekit';
import { expect, it } from 'vitest';
import { quitarParametros } from './sentry';

it('quita los parámetros de los errores de base en excepciones, mensaje y migas', () => {
	const { message } = new DrizzleQueryError('select $1', ['secreto\nparams: otro'], new Error('x'));
	const evento = quitarParametros({
		type: undefined,
		message,
		exception: { values: [{ value: message }, { value: 'params: de otra cosa' }] },
		breadcrumbs: [
			{ category: 'console', message: `Error: ${message}`, data: { arguments: [{ message }] } },
			{ category: 'console', message: 'normal', data: { arguments: ['normal'] } }
		]
	} as ErrorEvent);
	expect(JSON.stringify(evento)).not.toMatch(/secreto|otro"/);
	expect(evento.exception?.values?.map(({ value }) => value)).toEqual([
		'Failed query: select $1',
		'params: de otra cosa'
	]);
	expect(evento.breadcrumbs?.[1].data).toEqual({ arguments: ['normal'] });
});

it('no manda lo que se envió al servidor: puede tener contraseñas o claves', () => {
	const evento = quitarParametros({
		type: undefined,
		request: { url: '/x', data: '{"clave":"secreto"}' }
	} as ErrorEvent);
	expect(evento.request).toEqual({ url: '/x' });
});
