export const palabrasBusqueda = (busqueda: string) =>
	busqueda.trim().toLowerCase().split(/\s+/).filter(Boolean);

export function contienePalabras(texto: string, busqueda: string) {
	const contenido = texto.toLowerCase();
	return palabrasBusqueda(busqueda).every((palabra) => contenido.includes(palabra));
}
