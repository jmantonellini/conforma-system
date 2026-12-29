export type LineaReparto = { id: number; nombre: string; unidad: string; preparada: number };

export type OrdenReparto = {
	id: number;
	codigo: string;
	estado: 'preparada' | 'en_vehiculo';
	fecha_entrega: string | null;
	notas: string | null;
	lugar: string;
	direccion: string;
	mapa: string | null;
	observaciones: string | null;
	cliente: string;
	lineas: LineaReparto[];
};

export type DatosReparto = {
	usuario: { id: number; nombre: string };
	empresa: { razon_social: string; color: string | null };
	ordenes: OrdenReparto[];
};

export type RepartoGuardado = DatosReparto & { actualizado: number };

export type CargaEntrega = {
	recibio: string;
	lineas: { linea_id: number; cantidad: number }[];
	firma: Blob | null;
	firma_entrega: Blob | null;
	fotos: Blob[];
};

export type EntregaPendiente = CargaEntrega & {
	clave: string;
	usuario_id: number;
	orden_id: number;
	codigo: string;
	lugar: string;
	entregada_at: string;
	rechazo: string | null;
};
