import { redondearPrecio } from '#lib/utils/precios.ts';
import type {
	MaterialSnapshot,
	NuevoInsumoComercial,
	TipoLineaComercial
} from '#lib/modulos/ventas/tipos.ts';

export type { MaterialSnapshot } from '#lib/modulos/ventas/tipos.ts';

export type LineaInicial = {
	id: number;
	producto_id: number | null;
	insumo_id: number | null;
	visible_cliente: boolean;
	insumo_unidad: string | null;
	descripcion: string;
	cantidad: number;
	precio_unitario: number;
	precio_lista_unitario: number;
	costo_materiales: number;
	insumos_snapshot?: MaterialSnapshot[] | null;
};

export type ProductoOpcion = {
	id: number;
	nombre: string;
	receta_pendiente?: boolean;
	costo_materiales: number | null;
	precio_venta: number | null;
};

export type InsumoOpcion = {
	id: number;
	codigo: string;
	nombre: string;
	unidad: string;
	costo_unitario: number;
};

export type PlantillaInsumos = {
	id: number;
	nombre: string;
	descripcion: string | null;
	items: {
		id: number;
		codigo: string;
		nombre: string;
		unidad: string;
		costo_unitario: number | null;
		activo: boolean;
		cantidad: number;
	}[];
};

export type MaterialPlantilla = InsumoOpcion & { cantidad: number };

export type LineaEdicion = {
	idx: number;
	ref?: string;
	bloqueo?: string | null;
	receta_pendiente?: boolean;
	tipo: TipoLineaComercial;
	visible_cliente: boolean;
	producto_id: string;
	stock_ubicacion_id?: string;
	insumo_id: number | string | undefined;
	nuevo_insumo?: NuevoInsumoComercial;
	insumos_snapshot: MaterialSnapshot[];
	unidad: string;
	descripcion: string;
	cantidad: number;
	precio_unitario: number;
	precio_lista_unitario: number;
	precio_minimo_unitario: number;
	costo_materiales: number;
};

export type AccionesLinea = {
	onBuscarProducto?: (search: string) => Promise<void>;
	onEliminar: (lineaId: number) => void;
	onSeleccionarProducto: (lineaId: number, productoId: string) => void;
	onSeleccionarInsumo: (lineaId: number, insumoId: string) => void;
	onActualizar: (lineaId: number, cambios: Partial<LineaEdicion>) => void;
	onActualizarPrecio: (lineaId: number, precio: string) => void;
	onActualizarCostoInterno: (lineaId: number, costo: number) => void;
	onActualizarMargen: (lineaId: number, margen: string) => void;
	onAgregarInsumoAsociado: (lineaId: number, insumoId: number, cantidad: number) => void;
	onQuitarInsumoAsociado: (lineaId: number, indice: number) => void;
	onCargarPlantilla?: (lineaId: number) => void;
	onCrearProducto?: (lineaId: number, texto: string) => void;
	onCrearInsumo?: (lineaId: number, texto: string) => void;
};

export const llevaComposicion = (linea: Pick<LineaEdicion, 'tipo' | 'receta_pendiente'>) =>
	linea.tipo === 'concepto' || (linea.tipo === 'producto' && !!linea.receta_pendiente);

export const insumosAsociados = (linea: LineaEdicion) =>
	llevaComposicion(linea)
		? linea.insumos_snapshot
				.filter((material) => material.insumo_id != null)
				.map((material) => ({ insumo_id: Number(material.insumo_id), cantidad: material.cantidad }))
		: [];

export const sumarLineas = (lineas: LineaEdicion[]) =>
	redondearPrecio(
		lineas
			.filter((linea) => linea.visible_cliente)
			.reduce((suma, linea) => suma + linea.cantidad * linea.precio_unitario, 0)
	);

export const ORDEN_COTIZACIONES = ['numero', 'cliente', 'fecha', 'total', 'estado'] as const;
export type OrdenCotizaciones = (typeof ORDEN_COTIZACIONES)[number];
export const SIN_ASIGNAR = 'ninguno';
