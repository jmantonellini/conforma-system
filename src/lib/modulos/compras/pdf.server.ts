import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { cantidad, datosEmpresa, unir } from '#lib/server/pdf/comercial.ts';
import { formatearCuit } from '#lib/utils/cuit.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { obtenerOrdenCompra } from './compras.server';
import { renderizarOrdenCompra } from './pdf/orden';
import { ESTADO_ORDEN_COMPRA } from './tipos';

export async function generarPdfOrdenCompra(id: number, conImportes: boolean) {
	const [orden, empresa] = await Promise.all([obtenerOrdenCompra(id), obtenerEmpresa()]);
	const proveedor = orden.proveedor;

	const pdf = await renderizarOrdenCompra({
		codigo: orden.codigo,
		fecha: orden.fecha,
		entrega: orden.fecha_entrega,
		moneda: orden.moneda,
		estado: ESTADO_ORDEN_COMPRA[orden.estado].nombre,
		cancelada: orden.estado === 'cancelada',
		conImportes,
		condiciones: orden.condiciones,
		lugarEntrega: orden.lugar_entrega,
		observaciones: orden.observaciones,
		generadaPor: orden.creador,
		responsable: orden.responsable
			? unir([orden.responsable.nombre, orden.responsable.apellido], ' ')
			: null,
		total: orden.total,
		empresa: await datosEmpresa(empresa),
		proveedor: {
			razonSocial: proveedor.razon_social,
			cuit: proveedor.cuit ? formatearCuit(proveedor.cuit) : null,
			direccion:
				unir([
					unir([proveedor.calle, proveedor.numero], ' '),
					proveedor.ciudad,
					proveedor.provincia
				]) || null,
			contacto:
				unir(
					[
						proveedor.contacto_nombre,
						proveedor.contacto_telefono ?? proveedor.telefono,
						proveedor.contacto_email ?? proveedor.email
					],
					' · '
				) || null
		},
		lineas: orden.lineas.map((l) => ({
			codigo: l.codigo_proveedor || l.insumo_codigo || '',
			descripcion: l.descripcion,
			cantidad: unir([cantidad.format(l.cantidad), l.unidad], ' '),
			precio: l.precio_unitario,
			importe: redondearPrecio(l.cantidad * l.precio_unitario)
		}))
	});

	return { pdf, nombre: `${orden.codigo}.pdf` };
}
