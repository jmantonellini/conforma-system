const HORA = 60 * 60;

export const ENTIDADES_ARCHIVO = [
	'cotizacion',
	'pedido',
	'fabricacion',
	'producto',
	'unidad',
	'insumo',
	'empresa',
	'entrega',
	'empleado'
] as const;
export type EntidadArchivo = (typeof ENTIDADES_ARCHIVO)[number];

export function claveArchivo(datos: {
	empresaId: number;
	entidad: EntidadArchivo;
	id: number;
	uuid: string;
	extension: string;
}) {
	return `e${datos.empresaId}/${datos.entidad}/${datos.id}-${datos.uuid}.${datos.extension}`;
}

export const claveMiniatura = (clave: string) => `${clave.replace(/\.[^./]+$/, '')}.mini.webp`;

export function vigenciaEnlace(ahora: Date) {
	const inicio = new Date(ahora);
	inicio.setUTCMinutes(0, 0, 0);
	return { inicio, segundos: 2 * HORA };
}

export function disposicion(nombre: string) {
	const ascii = nombre
		.normalize('NFD')
		.replace(/[^\x20-\x7e]/g, '')
		.replace(/["\\]/g, '_');
	const codificado = encodeURIComponent(nombre).replace(
		/['()*]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
	);
	return `inline; filename="${ascii || 'archivo'}"; filename*=UTF-8''${codificado}`;
}
