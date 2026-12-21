export type ParteTexto = { texto: string; url?: string };

const ENLACE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
const LARGO_VISIBLE = 60;

const contar = (texto: string, caracter: string) => texto.split(caracter).length - 1;

function recortarCierre(enlace: string) {
	let limpio = enlace;
	while (limpio) {
		const ultimo = limpio.at(-1)!;
		const sobraParentesis = ultimo === ')' && contar(limpio, ')') > contar(limpio, '(');
		if (!sobraParentesis && !/[.,;:!?'\]}]/.test(ultimo)) break;
		limpio = limpio.slice(0, -1);
	}
	return limpio;
}

export function abreviarEnlace(enlace: string) {
	const corto = enlace.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
	return corto.length > LARGO_VISIBLE ? `${corto.slice(0, LARGO_VISIBLE - 1)}…` : corto;
}

export function separarEnlaces(texto: string): ParteTexto[] {
	const partes: ParteTexto[] = [];
	let desde = 0;
	for (const hallado of texto.matchAll(ENLACE)) {
		const enlace = recortarCierre(hallado[0]);
		const url = /^www\./i.test(enlace) ? `https://${enlace}` : enlace;
		if (!URL.canParse(url)) continue;
		if (hallado.index > desde) partes.push({ texto: texto.slice(desde, hallado.index) });
		partes.push({ texto: enlace, url });
		desde = hallado.index + enlace.length;
	}
	if (desde < texto.length) partes.push({ texto: texto.slice(desde) });
	return partes;
}
