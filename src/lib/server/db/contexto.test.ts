import { describe, expect, it } from 'vitest';
import { claveContexto, conEmpresa, contextoActual, sentenciaContexto } from './contexto';

describe('contexto de la conexión', () => {
	it('distingue la sede, para no reutilizar una conexión con otra', () => {
		const claves = [null, 0, 3].map((sede) =>
			claveContexto({ tipo: 'empresa', empresaId: 7, sede })
		);
		expect(new Set(claves).size).toBe(3);
	});

	it('fija la empresa y la sede juntas y las limpia al salir', () => {
		expect(sentenciaContexto({ tipo: 'empresa', empresaId: 7, sede: 3 })).toContain(
			"set_config('app.empresa_id', '7', false), set_config('app.sede_id', '3', false)"
		);
		expect(sentenciaContexto({ tipo: 'empresa', empresaId: 7, sede: 0 })).toContain(
			"set_config('app.sede_id', '0', false)"
		);
		for (const contexto of [
			{ tipo: 'empresa', empresaId: 7, sede: null },
			{ tipo: 'anonimo' },
			{ tipo: 'sistema' }
		] as const) {
			expect(sentenciaContexto(contexto)).toContain("set_config('app.sede_id', '', false)");
		}
	});

	it('guarda la sede de quien hace el pedido y rechaza una inválida', async () => {
		await conEmpresa(7, () => expect(contextoActual()).toMatchObject({ sede: 3 }), 3);
		await conEmpresa(7, () => expect(contextoActual()).toMatchObject({ sede: null }));
		expect(() => conEmpresa(7, () => null, -1)).toThrow('Sede inválida');
	});
});
