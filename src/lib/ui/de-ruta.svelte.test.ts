import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';

const navegacion = vi.hoisted(() => ({ page: null as unknown }));

vi.mock('$app/state', () => {
	let actual = $state.raw({ ruta: '/(app)/fabricacion/[id]', id: '6304' });
	navegacion.page = { ir: (ruta: string, id: string) => (actual = { ruta, id }) };
	return {
		page: {
			get route() {
				return { id: actual.ruta };
			},
			get params() {
				return { id: actual.id };
			}
		}
	};
});

const { page } = await import('$app/state');
const { deRuta } = await import('./de-ruta.svelte');
const { ir } = navegacion.page as { ir: (ruta: string, id: string) => void };

describe('deRuta', () => {
	it('sigue los cambios de su ruta e ignora los de otra página', () => {
		const leidos: number[] = [];
		const detener = $effect.root(() => {
			const id = deRuta('/(app)/fabricacion/[id]', () => Number(page.params.id));
			$effect(() => {
				leidos.push(id());
			});
		});
		flushSync();
		ir('/(app)/fabricacion/[id]', '6305');
		flushSync();
		ir('/(app)/pedidos/[id]', '29693');
		flushSync();
		detener();
		expect(leidos).toEqual([6304, 6305]);
	});
});
