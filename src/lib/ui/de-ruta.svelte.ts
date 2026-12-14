import { page } from '$app/state';
import type { RouteId } from '$app/types';

export function deRuta<T>(ruta: RouteId, leer: () => T) {
	let leido = false;
	let ultimo: T;
	const valor = $derived.by(() => {
		if (page.route.id === ruta || !leido) {
			ultimo = leer();
			leido = true;
		}
		return ultimo;
	});
	return () => valor;
}
