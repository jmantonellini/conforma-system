export const aplicarEstilo = (html: string) =>
	html.replace('<html lang="es-AR"', '<html lang="es-AR" data-estilo="taller"');

export const usaEstiloTaller = (valor: string | undefined) => valor === 'taller';
