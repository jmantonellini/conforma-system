import {
	insumosAsociados,
	type InsumoOpcion,
	type LineaEdicion,
	type ProductoOpcion
} from '#lib/modulos/cotizaciones/tipos.ts';
import type { getDatosCreacionPedido } from '#lib/modulos/pedidos/pedidos-consultas.remote.ts';
import { getProductosCatalogo } from '#lib/modulos/productos/productos.remote.ts';

type Datos = Awaited<ReturnType<typeof getDatosCreacionPedido>>;
type Producto = { id: number; nombre: string } & Partial<ProductoOpcion>;

const opcionProducto = ({ id, nombre, ...producto }: Producto): ProductoOpcion => ({
	id,
	nombre,
	costo_materiales: producto.costo_materiales ?? null,
	precio_venta: producto.precio_venta ?? null
});

export function catalogoLineas(datos: Datos) {
	let productos = $state(datos.productos.data.map(opcionProducto));
	let ultima = 0;

	return {
		insumos: datos.insumos.data.map(
			({ id, codigo, nombre, unidad, costo_unitario }): InsumoOpcion => ({
				id,
				codigo,
				nombre,
				unidad,
				costo_unitario: costo_unitario ?? 0
			})
		),
		tiposInsumo: datos.tiposInsumo,
		categoriasInsumo: datos.categoriasInsumo,
		unidadesInsumo: datos.unidadesInsumo,
		get productos() {
			return productos;
		},
		async onBuscarProducto(search: string) {
			const solicitud = ++ultima;
			const { data } = await getProductosCatalogo({ search: search || undefined, limit: 100 });
			if (solicitud !== ultima) return;
			productos = data.map(({ id, nombre }) => opcionProducto({ id, nombre }));
		}
	};
}

export const lineaParaGuardar = (linea: LineaEdicion) => ({
	tipo: linea.tipo,
	visible_cliente: linea.visible_cliente,
	producto_id: linea.producto_id || undefined,
	insumo_id: linea.tipo === 'insumo' ? Number(linea.insumo_id) || undefined : undefined,
	nuevo_insumo: linea.nuevo_insumo,
	cantidad: linea.cantidad,
	precio: linea.precio_unitario,
	precio_lista: linea.precio_lista_unitario,
	costo_materiales: linea.costo_materiales,
	descripcion: linea.descripcion,
	insumos_asociados: insumosAsociados(linea)
});
