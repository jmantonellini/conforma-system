import { beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmar } from '#lib/ui/confirmar.svelte.ts';
import { marcarEntregado } from './envios.remote.ts';
import { confirmarEntrega } from './entregar.ts';

vi.mock('./envios.remote.ts', () => ({ marcarEntregado: vi.fn() }));
vi.mock('#lib/ui/confirmar.svelte.ts', () => ({
	confirmar: vi.fn(),
	confirmarYEjecutar: async ({ ejecutar }: { ejecutar: () => unknown }) => {
		if (await confirmar({ titulo: '', mensaje: '' })) await ejecutar();
	}
}));

beforeEach(() => vi.clearAllMocks());

describe('confirmarEntrega', () => {
	it('marca entregado solo si se confirma', async () => {
		vi.mocked(confirmar).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
		await confirmarEntrega({ id: 7, transportista: 'Andreani' });
		expect(marcarEntregado).not.toHaveBeenCalled();
		await confirmarEntrega({ id: 7, transportista: 'Andreani' });
		expect(marcarEntregado).toHaveBeenCalledWith('7');
	});
});
