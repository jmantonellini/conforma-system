import { beforeEach, describe, expect, it, vi } from 'vitest';
import { alEnviar, intentar } from './acciones.ts';
import { toast } from './toast.svelte.ts';

vi.mock('./toast.svelte.ts', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#lib/ui/toast.svelte.ts', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const formulario = (resultado: boolean | Error) => ({
	submit: async () => {
		if (resultado instanceof Error) throw resultado;
		return resultado;
	}
});

beforeEach(() => vi.clearAllMocks());

describe('intentar', () => {
	it('avisa el éxito y marca el pendiente mientras dura', async () => {
		const pendiente = vi.fn();
		const listo = await intentar({ error: 'Falló', exito: 'Guardado', pendiente }, () =>
			expect(pendiente).toHaveBeenLastCalledWith(true)
		);
		expect(listo).toBe(true);
		expect(toast.success).toHaveBeenCalledWith('Guardado');
		expect(pendiente).toHaveBeenLastCalledWith(false);
	});

	it('muestra el mensaje del servidor y libera el pendiente', async () => {
		const pendiente = vi.fn();
		const listo = await intentar({ error: 'No se pudo anular', exito: 'Anulado', pendiente }, () =>
			Promise.reject({ body: { message: 'Ya está anulado' } })
		);
		expect(listo).toBe(false);
		expect(toast.error).toHaveBeenCalledWith('Ya está anulado');
		expect(toast.success).not.toHaveBeenCalled();
		expect(pendiente).toHaveBeenLastCalledWith(false);
	});

	it('respeta un mensaje fijo', async () => {
		await intentar({ error: () => 'No se pudo' }, () => Promise.reject(new Error('detalle')));
		expect(toast.error).toHaveBeenCalledWith('No se pudo');
	});
});

describe('alEnviar', () => {
	it('avisa y continúa cuando el envío es válido', async () => {
		const despues = vi.fn();
		await alEnviar({ exito: () => 'Creado', despues })(formulario(true));
		expect(toast.success).toHaveBeenCalledWith('Creado');
		expect(despues).toHaveBeenCalled();
	});

	it('no continúa cuando el envío es inválido', async () => {
		const despues = vi.fn();
		await alEnviar({ exito: 'Creado', invalido: 'Revisá', despues })(formulario(false));
		expect(toast.error).toHaveBeenCalledWith('Revisá');
		expect(toast.success).not.toHaveBeenCalled();
		expect(despues).not.toHaveBeenCalled();
	});

	it('atrapa el error solo si hay mensaje', async () => {
		await alEnviar({ error: 'No se pudo' })(formulario(new Error('Sin stock')));
		expect(toast.error).toHaveBeenCalledWith('Sin stock');
		await expect(alEnviar({})(formulario(new Error('Sin stock')))).rejects.toThrow('Sin stock');
	});
});
