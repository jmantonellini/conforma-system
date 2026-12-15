import logoUrl from '#lib/assets/Logo.png';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { logoEmpresa } from '#lib/server/pdf/imagenes.ts';
import { formatearCuit } from '#lib/utils/cuit.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { obtenerOrdenCompra } from './compras.server';
import { renderizarOrdenCompra } from './pdf/orden';
import { ESTADO_ORDEN_COMPRA } from './tipos';

const unir = (partes: (string | null | undefined | false)[], separador = ', ') =>
	partes
		.map((parte) => (parte || '').trim())
		.filter(Boolean)
		.join(separador);

const cantidad = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });

export async function generarPdfOrdenCompra(id: number, conImportes: boolean) {
	const [orden, empresa] = await Promise.all([obtenerOrdenCompra(id), obtenerEmpresa()]);
	const logo = await logoEmpresa(empresa?.logo_url, logoUrl).catch(() => null);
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
		empresa: {
			razonSocial: empresa?.razon_social || 'Conforma',
			cuit: empresa?.cuit ? formatearCuit(empresa.cuit) : null,
			direccion: empresa?.direccion ?? null,
			telefono: empresa?.telefono ?? null,
			email: empresa?.email ?? null,
			logo
		},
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
