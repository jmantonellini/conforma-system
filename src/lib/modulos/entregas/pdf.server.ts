import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { cantidad, datosEmpresa, unir } from '#lib/server/pdf/comercial.ts';
import { formatearCuit } from '#lib/utils/cuit.ts';
import type { AccesoEntregas } from './acceso.server';
import { leerObjeto } from '#lib/server/almacenamiento.ts';
import { imagenEnCache } from '#lib/server/pdf/imagenes.ts';
import { comprobantesEntrega } from './comprobantes.server';
import { obtenerOrdenEntrega } from './consultas.server';
import { renderizarRemito } from './pdf/remito';

export async function generarRemitoEntrega(id: number, acceso: AccesoEntregas) {
	const [orden, empresa] = await Promise.all([obtenerOrdenEntrega(id, acceso), obtenerEmpresa()]);
	const { lugar, cliente } = orden;
	const comprobantes = orden.estado === 'entregada' ? await comprobantesEntrega(id) : [];
	const firma = (categoria: string) => {
		const clave = comprobantes.find((c) => c.categoria === categoria)?.clave;
		if (!clave) return null;
		return imagenEnCache(clave, () => leerObjeto(clave)).catch((error) => {
			console.error(`[pdf] No se pudo leer la firma de ${orden.codigo}`, error);
			return null;
		});
	};
	const [firmaRecibe, firmaEntrega] = await Promise.all([
		firma('firma_recibe'),
		firma('firma_entrega')
	]);
	const lineas = orden.lineas
		.map((linea) => ({
			...linea,
			cantidad: linea.cantidad_entregada ?? linea.cantidad_preparada ?? linea.cantidad
		}))
		.filter((linea) => linea.cantidad > 0);
	const pdf = await renderizarRemito({
		codigo: orden.codigo,
		fecha: orden.entregada_at ?? orden.fecha,
		anulada: orden.estado === 'anulada',
		ordenCompra: orden.orden_compra_cliente,
		supervisor: orden.supervisor,
		recibio: orden.recibio,
		entrego: orden.entrego,
		firmaRecibe,
		firmaEntrega,
		empresa: await datosEmpresa(empresa),
		cliente: {
			razonSocial: cliente.razon_social,
			cuit: cliente.cuit ? formatearCuit(cliente.cuit) : null
		},
		lugar: {
			nombre: lugar.nombre,
			direccion: unir([lugar.direccion, lugar.localidad, lugar.provincia]) || null
		},
		lineas: lineas.map((linea) => ({
			codigo: linea.codigo,
			descripcion: linea.nombre,
			cantidad: `${cantidad.format(linea.cantidad)} ${linea.unidad}`
		}))
	});
	return { pdf, nombre: `${orden.codigo}.pdf` };
}
