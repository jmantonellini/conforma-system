import { expect, it, vi } from 'vitest';
import { resolverInquilino } from './inquilino';

const consultas = vi.hoisted(() => ({ cantidad: 0 }));

vi.mock('$app/env/private', () => ({ DOMINIO_BASE: 'ejemplo.com' }));
vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
vi.mock('#lib/server/db/contexto.ts', () => ({
	comoSistema: async () => {
		consultas.cantidad++;
		return [];
	}
}));

const resolver = (subdominio: string) =>
	resolverInquilino({
		request: new Request('http://localhost', { headers: { host: `${subdominio}.ejemplo.com` } }),
		url: new URL('http://localhost')
	} as never);

it('recuerda los subdominios hasta un tope y descarta el más viejo', async () => {
	await resolver('primero');
	await resolver('primero');
	expect(consultas.cantidad).toBe(1);
	for (let i = 0; i < 1000; i++) await resolver(`otro-${i}`);
	expect(consultas.cantidad).toBe(1001);
	await resolver('otro-999');
	expect(consultas.cantidad).toBe(1001);
	await resolver('primero');
	expect(consultas.cantidad).toBe(1002);
});
