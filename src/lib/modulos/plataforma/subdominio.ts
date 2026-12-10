export const RESERVADOS = new Set([
	'www',
	'app',
	'api',
	'admin',
	'staging',
	'prueba',
	'pruebas',
	'demo',
	'mail',
	'correo',
	'soporte',
	'ayuda',
	'plataforma',
	'registro',
	'login',
	'static',
	'cdn'
]);

export const PATRON_SUBDOMINIO = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

export function sugerirSubdominio(nombre: string) {
	return nombre
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/\b(s\.?a\.?s?|s\.?r\.?l|s\.?a\.?u)\b\.?/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 30)
		.replace(/-+$/g, '');
}

export function problemaSubdominio(valor: string) {
	if (!PATRON_SUBDOMINIO.test(valor))
		return 'Entre 3 y 30 letras minúsculas, números o guiones, sin guion al principio ni al final';
	if (RESERVADOS.has(valor)) return 'Ese subdominio está reservado';
	return null;
}

export type DestinoHost =
	{ tipo: 'libre' } | { tipo: 'raiz' } | { tipo: 'empresa'; subdominio: string };

export function destinoDelHost(host: string | null, dominioBase: string | undefined): DestinoHost {
	const base = dominioBase?.trim().toLowerCase().replace(/^\.+/, '');
	const nombre = host?.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
	if (!base || !nombre) return { tipo: 'libre' };
	if (nombre === base || nombre === `www.${base}`) return { tipo: 'raiz' };
	if (!nombre.endsWith(`.${base}`)) return { tipo: 'libre' };
	const subdominio = nombre.slice(0, -base.length - 1);
	if (subdominio.includes('.')) return { tipo: 'libre' };
	return { tipo: 'empresa', subdominio };
}
