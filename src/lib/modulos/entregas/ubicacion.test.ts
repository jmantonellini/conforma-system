import { describe, expect, it } from 'vitest';
import { enlaceMapa, leerCoordenadas } from './ubicacion';

describe('leerCoordenadas', () => {
	it('lee lo que copia Google Maps', () => {
		expect(leerCoordenadas('-31.4201, -64.1888')).toEqual({
			latitud: -31.4201,
			longitud: -64.1888
		});
		expect(leerCoordenadas(' (-31.4201,-64.1888) ')).toEqual({
			latitud: -31.4201,
			longitud: -64.1888
		});
	});

	it.each(['', 'Av. Colón 100', '-31.4201', '-91, 10', '10, 181', '1,2,3'])(
		'rechaza "%s"',
		(texto) => expect(leerCoordenadas(texto)).toBeNull()
	);
});

describe('enlaceMapa', () => {
	const vacio = {
		latitud: null,
		longitud: null,
		direccion: null,
		localidad: null,
		provincia: null
	};

	it('prefiere las coordenadas', () => {
		expect(enlaceMapa({ ...vacio, latitud: 0, longitud: -64.5, direccion: 'Colón 100' })).toContain(
			'query=0%2C-64.5'
		);
	});

	it('usa la dirección si no hay coordenadas', () => {
		expect(enlaceMapa({ ...vacio, direccion: 'Colón 100', provincia: 'Córdoba' })).toContain(
			encodeURIComponent('Colón 100, Córdoba')
		);
	});

	it('no enlaza solo con la localidad', () => {
		expect(enlaceMapa({ ...vacio, localidad: 'Córdoba' })).toBeNull();
	});
});
