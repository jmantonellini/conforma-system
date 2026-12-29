export function variablesDePrueba() {
	const cadena = process.env.TEST_DATABASE_URL;
	if (!cadena) return {};
	const url = new URL(cadena);
	const nombre = decodeURIComponent(url.pathname.slice(1));
	if (!nombre.toLowerCase().includes('test')) {
		throw new Error('TEST_DATABASE_URL tiene que apuntar a una base con "test" en el nombre');
	}
	if (!['localhost', '127.0.0.1'].includes(url.hostname)) {
		throw new Error('TEST_DATABASE_URL tiene que ser una base local');
	}
	return {
		DB_HOST: url.hostname,
		DB_PORT: url.port || '5432',
		DB_USER: decodeURIComponent(url.username),
		DB_PASSWORD: decodeURIComponent(url.password),
		DB_NAME: nombre
	};
}
