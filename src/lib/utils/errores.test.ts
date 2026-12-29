import { describe, expect, it } from 'vitest';
import { mensajeServidor } from './errores.ts';

describe('mensajeServidor', () => {
	it('usa solo el mensaje que manda el servidor', () => {
		expect(mensajeServidor({ body: { message: 'Ya existe' } }, 'No se pudo')).toBe('Ya existe');
		expect(mensajeServidor(new Error('detalle'), 'No se pudo')).toBe('No se pudo');
	});
});
