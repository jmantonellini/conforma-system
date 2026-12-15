import { page } from '$app/state';
import type { RouteId, RouteParams } from '$app/types';

export function deRuta<R extends RouteId, T>(ruta: R, leer: (params: RouteParams<R>) => T) {
	let leido = false;
	let ultimo: T;
	const valor = $derived.by(() => {
		if (page.route.id === ruta || !leido) {
			ultimo = leer(page.params as RouteParams<R>);
			leido = true;
		}
		return ultimo;
	});
	return () => valor;
}
