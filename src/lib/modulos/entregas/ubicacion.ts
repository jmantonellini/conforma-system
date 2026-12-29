type Coordenadas = { latitud: number; longitud: number };

const COORDENADAS = /^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/;

export function leerCoordenadas(texto: string): Coordenadas | null {
	const partes = COORDENADAS.exec(texto.trim());
	if (!partes) return null;
	const [latitud, longitud] = [Number(partes[1]), Number(partes[2])];
	if (Math.abs(latitud) > 90 || Math.abs(longitud) > 180) return null;
	return { latitud, longitud };
}

export function enlaceMapa(lugar: {
	latitud: number | null;
	longitud: number | null;
	direccion: string | null;
	localidad: string | null;
	provincia: string | null;
}) {
	const destino =
		lugar.latitud !== null && lugar.longitud !== null
			? `${lugar.latitud},${lugar.longitud}`
			: lugar.direccion &&
				[lugar.direccion, lugar.localidad, lugar.provincia].filter(Boolean).join(', ');
	return destino
		? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(destino)}`
		: null;
}
