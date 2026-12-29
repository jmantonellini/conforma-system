import { describe, expect, it } from 'vitest';
import { remotaInvocada } from './remota';

const invocada = (ruta: string) => remotaInvocada(new URL(ruta, 'http://localhost'));

describe('remotaInvocada', () => {
	it('toma el nombre de la remota', () => {
		expect(invocada('/_app/remote/abc123/getPedidos')).toBe('getPedidos');
		expect(invocada('/pedidos?/remote=abc123%2FcrearPedido')).toBe('crearPedido');
	});

	it('ignora lo que venga después del nombre', () => {
		expect(invocada('/_app/remote/abc123/crearPedido/logout')).toBe('crearPedido');
		expect(invocada('/pedidos?/remote=abc123%2FcrearPedido%2Flogin')).toBe('crearPedido');
	});

	it('no encuentra remota en una ruta común', () => {
		expect(invocada('/pedidos')).toBeNull();
	});
});
