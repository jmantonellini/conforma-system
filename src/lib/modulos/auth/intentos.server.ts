const MAXIMO_FALLOS = 10;
const VENTANA_MS = 15 * 60_000;
const MAXIMO_CLAVES = 10_000;

const fallos = new Map<string, { cantidad: number; vence: number }>();

export const claveIntento = (username: string, ip: string) => `${ip}|${username.slice(0, 100)}`;

export function reservarIntento(clave: string) {
	const previo = fallos.get(clave);
	if (previo && previo.vence > Date.now()) {
		if (previo.cantidad >= MAXIMO_FALLOS) return false;
		previo.cantidad++;
		return true;
	}
	fallos.delete(clave);
	if (fallos.size >= MAXIMO_CLAVES) fallos.delete(fallos.keys().next().value!);
	fallos.set(clave, { cantidad: 1, vence: Date.now() + VENTANA_MS });
	return true;
}

export const olvidarIntentos = (clave: string) => fallos.delete(clave);
