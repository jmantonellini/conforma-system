import { asc, eq } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import logoUrl from '#lib/assets/Logo.png';
import { db } from '#lib/server/db/index.ts';
import {
	cheques,
	contactos,
	cuentas_fondos,
	facturas,
	pagos,
	pedidos,
	recibo_imputaciones,
	recibo_medios,
	recibos
} from '#lib/server/db/schema/index.ts';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { logoEmpresa } from '#lib/server/pdf/imagenes.ts';
import { formatearCuit } from '#lib/utils/cuit.ts';
import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
import { renderizarRecibo } from './pdf/recibo';
import {
	ETIQUETA_IMPUESTO,
	ETIQUETA_MEDIO,
	claseFactura,
	formatearFactura,
	formatearRecibo
} from './tipos';

const fecha = (valor: Date) =>
	valor.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });

const unir = (partes: (string | null | undefined | false)[], separador = ', ') =>
	partes
		.map((parte) => (parte || '').trim())
		.filter(Boolean)
		.join(separador);

export async function generarPdfRecibo(id: number) {
	const [[recibo], medios, imputaciones, imputacionesFacturas, empresa] = await Promise.all([
		db
			.select({
				numero: recibos.numero,
				fecha: recibos.fecha,
				moneda: recibos.moneda,
				tipo_cambio: recibos.tipo_cambio,
				total: recibos.total,
				anulado: recibos.anulado,
				ajuste: recibos.ajuste,
				comprobante_externo: recibos.comprobante_externo,
				observaciones: recibos.observaciones,
				cliente: contactos
			})
			.from(recibos)
			.innerJoin(contactos, eq(contactos.id, recibos.contacto_id))
			.where(eq(recibos.id, id)),
		db
			.select({
				tipo: recibo_medios.tipo,
				importe: recibo_medios.importe,
				detalle: recibo_medios.detalle,
				impuesto: recibo_medios.impuesto,
				certificado: recibo_medios.certificado,
				cuenta: cuentas_fondos.nombre,
				cheque: {
					banco: cheques.banco,
					numero: cheques.numero,
					fecha_pago: cheques.fecha_pago,
					electronico: cheques.electronico,
					librador: cheques.librador
				}
			})
			.from(recibo_medios)
			.leftJoin(cuentas_fondos, eq(cuentas_fondos.id, recibo_medios.cuenta_id))
			.leftJoin(cheques, eq(cheques.id, recibo_medios.cheque_id))
			.where(eq(recibo_medios.recibo_id, id))
			.orderBy(asc(recibo_medios.id)),
		db
			.select({
				pedido: pedidos.numero_pedido,
				monto: pagos.monto,
				monto_aplicado: pagos.monto_aplicado,
				moneda_pedido: pedidos.moneda
			})
			.from(pagos)
			.innerJoin(pedidos, eq(pedidos.id, pagos.pedido_id))
			.where(eq(pagos.recibo_id, id))
			.orderBy(asc(pagos.id)),
		db
			.select({
				tipo: facturas.tipo,
				punto_venta: facturas.punto_venta,
				numero: facturas.numero,
				importe: recibo_imputaciones.importe
			})
			.from(recibo_imputaciones)
			.innerJoin(facturas, eq(facturas.id, recibo_imputaciones.factura_id))
			.where(eq(recibo_imputaciones.recibo_id, id))
			.orderBy(asc(recibo_imputaciones.id)),
		obtenerEmpresa()
	]);
	if (!recibo) error(404, 'Recibo no encontrado');
	if (recibo.ajuste)
		error(400, 'Un ajuste de saldo no es un cobro y no tiene recibo para el cliente');
	const logo = await logoEmpresa(empresa?.logo_url, logoUrl).catch(() => null);
	const moneda = recibo.moneda === 'USD' ? 'USD' : 'ARS';
	const cliente = recibo.cliente;
	const aplicadoFacturas = imputacionesFacturas.map((f) => ({
		pedido: formatearFactura(f.tipo, f.punto_venta, f.numero),
		importe: claseFactura(f.tipo) === 'credito' ? -f.importe : f.importe
	}));
	const imputado = redondearPrecio(
		imputaciones.reduce((s, i) => s + i.monto, 0) +
			aplicadoFacturas.reduce((s, f) => s + f.importe, 0)
	);
	const codigo = formatearRecibo(recibo.numero);

	const pdf = await renderizarRecibo({
		codigo,
		fecha: recibo.fecha,
		moneda,
		tipoCambio: recibo.tipo_cambio,
		total: recibo.total,
		anulado: recibo.anulado,
		comprobanteExterno: recibo.comprobante_externo,
		observaciones: recibo.observaciones,
		empresa: {
			razonSocial: empresa?.razon_social || 'Conforma',
			cuit: empresa?.cuit ? formatearCuit(empresa.cuit) : null,
			direccion: empresa?.direccion ?? null,
			telefono: empresa?.telefono ?? null,
			email: empresa?.email ?? null,
			logo
		},
		cliente: {
			razonSocial: cliente.razon_social,
			cuit: cliente.cuit ? formatearCuit(cliente.cuit) : null,
			direccion:
				unir([
					unir([cliente.calle, cliente.numero], ' '),
					cliente.piso && `piso ${cliente.piso}`,
					cliente.departamento && `depto. ${cliente.departamento}`,
					cliente.ciudad,
					cliente.provincia
				]) || null
		},
		medios: medios.map((m) => ({
			medio: m.tipo === 'cheque' && m.cheque?.electronico ? 'E-cheq' : ETIQUETA_MEDIO[m.tipo],
			detalle:
				m.tipo === 'cheque' && m.cheque
					? unir(
							[
								`${m.cheque.banco} N° ${m.cheque.numero}`,
								`cobro ${fecha(m.cheque.fecha_pago)}`,
								m.cheque.librador
							],
							' · '
						)
					: m.tipo === 'retencion'
						? unir(
								[
									m.impuesto && `Retención ${ETIQUETA_IMPUESTO[m.impuesto]}`,
									m.certificado && `certificado ${m.certificado}`
								],
								' · '
							)
						: unir([m.cuenta, m.detalle], ' · '),
			importe: m.importe
		})),
		imputaciones: [
			...aplicadoFacturas.map((f) => ({
				...f,
				descontado: formatearMoneda(f.importe, 'ARS')
			})),
			...imputaciones.map((i) => ({
				pedido: i.pedido,
				importe: i.monto,
				descontado: formatearMoneda(i.monto_aplicado, i.moneda_pedido)
			}))
		],
		aCuenta: recibo.anulado ? 0 : redondearPrecio(recibo.total - imputado)
	});

	return { pdf, nombre: `${codigo}.pdf` };
}
