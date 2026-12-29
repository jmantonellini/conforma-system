export type Punto = { x: number; y: number };

const LARGO_MINIMO = 0.08;

export function trazoSuficiente(trazos: Punto[][]) {
	let largo = 0;
	for (const trazo of trazos) {
		for (let i = 1; i < trazo.length; i++) {
			largo += Math.hypot(trazo[i].x - trazo[i - 1].x, trazo[i].y - trazo[i - 1].y);
		}
	}
	return largo >= LARGO_MINIMO;
}
