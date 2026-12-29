type Oklch = { l: number; c: number; h: number };
export type Tonos = { primary: string; contenido: string };

const FONDO_CLARO = '#f6f7f9';
const FONDO_OSCURO = '#1a1c21';
const CONTRASTE = 5;

const aLineal = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const aSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

const canales = (hex: string) =>
	[1, 3, 5].map((i) => aLineal(parseInt(hex.slice(i, i + 2), 16) / 255));

const aHex = (valores: number[]) =>
	'#' +
	valores
		.map((v) =>
			Math.round(Math.min(Math.max(v, 0), 1) * 255)
				.toString(16)
				.padStart(2, '0')
		)
		.join('');

function aOklch(hex: string): Oklch {
	const [r, g, b] = canales(hex);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
	const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
	const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
	return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

function deOklch({ l: L, c, h }: Oklch): string {
	const A = c * Math.cos(h);
	const B = c * Math.sin(h);
	const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
	const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
	const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
	const rgb = [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
	];
	if (c > 0.001 && rgb.some((v) => v < -0.0005 || v > 1.0005)) {
		return deOklch({ l: L, c: c * 0.95, h });
	}
	return aHex(rgb.map((v) => aSrgb(Math.max(v, 0))));
}

const luminancia = (hex: string) => {
	const [r, g, b] = canales(hex);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function contraste(a: string, b: string) {
	const [menor, mayor] = [luminancia(a), luminancia(b)].sort((x, y) => x - y);
	return (mayor + 0.05) / (menor + 0.05);
}

function legible(base: Oklch, fondo: string, paso: number) {
	let l = base.l;
	let color = deOklch(base);
	while (contraste(color, fondo) < CONTRASTE && l > 0 && l < 1) {
		l += paso;
		color = deOklch({ ...base, l });
	}
	return color;
}

export const esColorHex = (valor: string) => /^#[0-9a-f]{6}$/i.test(valor);

export function tonosDeMarca(hex: string | null | undefined) {
	if (!hex || !esColorHex(hex)) return null;
	const { l, c, h } = aOklch(hex);
	const claro: Tonos = {
		primary: legible({ l: Math.min(l, 0.62), c: Math.min(c, 0.17), h }, FONDO_CLARO, -0.005),
		contenido: deOklch({ l: 0.98, c: Math.min(c, 0.01), h })
	};
	const oscuro: Tonos = {
		primary: legible(
			{ l: Math.min(Math.max(l, 0.66), 0.85), c: Math.min(c, 0.15), h },
			FONDO_OSCURO,
			0.005
		),
		contenido: deOklch({ l: 0.18, c: Math.min(c, 0.03), h })
	};
	return { claro, oscuro };
}

export const variablesDeTono = ({ primary, contenido }: Tonos) =>
	`--color-primary:${primary};--color-primary-content:${contenido}`;

export function estiloDeMarca(hex: string | null | undefined) {
	const tonos = tonosDeMarca(hex);
	if (!tonos) return '';
	return `:root[data-theme='light']{${variablesDeTono(tonos.claro)}}:root[data-theme='dark']{${variablesDeTono(tonos.oscuro)}}`;
}

export function colorDominante(pixeles: Uint8ClampedArray) {
	const grupos = new Map<string, { n: number; suma: number[] }>();
	for (let i = 0; i < pixeles.length; i += 4) {
		const [r, g, b, a] = pixeles.subarray(i, i + 4);
		if (a < 128 || Math.max(r, g, b) - Math.min(r, g, b) < 40) continue;
		const clave = `${r >> 5},${g >> 5},${b >> 5}`;
		const grupo = grupos.get(clave) ?? { n: 0, suma: [0, 0, 0] };
		grupo.n++;
		grupo.suma = [grupo.suma[0] + r, grupo.suma[1] + g, grupo.suma[2] + b];
		grupos.set(clave, grupo);
	}
	const mayor = [...grupos.values()].sort((a, b) => b.n - a.n)[0];
	return mayor ? aHex(mayor.suma.map((v) => v / mayor.n / 255)) : null;
}
