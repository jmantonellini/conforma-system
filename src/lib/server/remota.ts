export function remotaInvocada(url: URL) {
	const prefijo = '/_app/remote/';
	const ruta = url.pathname.startsWith(prefijo)
		? url.pathname.slice(prefijo.length)
		: url.searchParams.get('/remote');
	return ruta === null ? null : (ruta.split('/')[1] ?? ruta);
}
