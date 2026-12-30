import { expect, it } from 'vitest';
import { consultaDesdeUrl } from './consulta';

it('lee los filtros del consumo y descarta lo que no es un id', () => {
	const params = new URLSearchParams('seccion=entregas&cliente=3,x&lugar=4,5&insumo=-1');
	expect(consultaDesdeUrl(params)).toMatchObject({
		seccion: 'entregas',
		periodo: 'mes',
		clientes: [3],
		lugares: [4, 5],
		insumos: []
	});
});
