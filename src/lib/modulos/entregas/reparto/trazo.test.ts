import { expect, it } from 'vitest';
import { trazoSuficiente } from './trazo';

it('un toque suelto no cuenta como firma', () => {
	const toque = [{ x: 0.5, y: 0.1 }];
	expect(trazoSuficiente([])).toBe(false);
	expect(trazoSuficiente([toque, [...toque, { x: 0.51, y: 0.1 }]])).toBe(false);
	expect(
		trazoSuficiente([
			[...toque, { x: 0.55, y: 0.1 }],
			[...toque, { x: 0.45, y: 0.1 }]
		])
	).toBe(true);
});
