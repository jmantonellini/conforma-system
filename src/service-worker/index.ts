import { version } from '$app/env';
import { immutable } from '$app/manifest';
import { self } from '$app/service-worker';

const PANTALLA = '/reparto';
const VARIABLES = '/_app/env.js';
const ICONO = '/favicon.svg';
const SUELTOS = [VARIABLES, ICONO];
const PREFIJO = 'reparto-';
const CACHE = `${PREFIJO}${version}`;
const archivos = new Set(immutable.map(({ path }) => new URL(path, self.location.origin).pathname));

async function descargar() {
	const cache = await caches.open(CACHE);
	await Promise.all(
		[...archivos].map(async (ruta) => {
			const anterior = await caches.match(ruta);
			if (anterior) await cache.put(ruta, anterior);
			else await cache.add(ruta);
		})
	);
	await cache.addAll(
		[PANTALLA, ...SUELTOS].map((ruta) => new Request(ruta, { cache: 'no-store' }))
	);
}

async function limpiar() {
	const viejas = (await caches.keys()).filter(
		(nombre) => nombre.startsWith(PREFIJO) && nombre !== CACHE
	);
	await Promise.all(viejas.map((nombre) => caches.delete(nombre)));
	await self.clients.claim();
}

self.addEventListener('install', (evento) => {
	evento.waitUntil(descargar().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (evento) => {
	evento.waitUntil(limpiar());
});

self.addEventListener('fetch', (evento) => {
	const { request } = evento;
	if (request.method !== 'GET') return;
	const { origin, pathname } = new URL(request.url);
	if (origin !== self.location.origin) return;
	const esPantalla = request.mode === 'navigate' && pathname === PANTALLA;
	if (!esPantalla && !SUELTOS.includes(pathname) && !archivos.has(pathname)) return;
	evento.respondWith(
		caches
			.open(CACHE)
			.then((cache) => cache.match(esPantalla ? PANTALLA : pathname, { ignoreVary: true }))
			.then((guardado) => guardado ?? fetch(request))
	);
});
