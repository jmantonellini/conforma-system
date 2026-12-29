import { sql } from 'drizzle-orm';
import type { Tx } from './index';
import { conBaseDePrueba, type EmpresaDePrueba } from './prueba';
import { usarTx } from './prueba-mock';
import {
	contactos,
	estados,
	facturas,
	lineas_pedido,
	pedidos,
	productos,
	recibo_imputaciones,
	recibos
} from './schema';

let secuencia = 0;
const siguiente = () => ++secuencia;

export const conDb = (probar: Parameters<typeof conBaseDePrueba>[0]) =>
	conBaseDePrueba(async (contexto) => {
		usarTx(contexto.tx);
		try {
			await probar(contexto);
		} finally {
			usarTx(undefined);
		}
	});

export async function comoEmpresa<T>(
	tx: Tx,
	{ id }: EmpresaDePrueba,
	propia: EmpresaDePrueba,
	crear: () => Promise<T>
) {
	const usar = (empresaId: number) =>
		tx.execute(sql`select set_config('app.empresa_id', ${String(empresaId)}, true)`);
	await usar(id);
	const resultado = await crear();
	await usar(propia.id);
	return resultado;
}

export async function crearEstado(
	tx: Tx,
	slug: string,
	flujo: 'cotizacion' | 'pedido' | 'fabricacion' = 'pedido',
	es_final = false
) {
	const [estado] = await tx
		.insert(estados)
		.values({ flujo, slug, nombre: slug, grupo: slug, orden: siguiente(), es_final })
		.returning();
	return estado;
}

export async function crearClienteDePrueba(
	tx: Tx,
	valores: Partial<typeof contactos.$inferInsert> = {}
) {
	const [cliente] = await tx
		.insert(contactos)
		.values({ razon_social: `Cliente ${siguiente()}`, es_cliente: true, ...valores })
		.returning();
	return cliente;
}

export async function crearPedidoDePrueba(
	tx: Tx,
	valores: Partial<typeof pedidos.$inferInsert> & { contacto_id: number; estado_id: number }
) {
	const [pedido] = await tx
		.insert(pedidos)
		.values({
			numero_pedido: `PED-${siguiente()}`,
			fecha_pedido: new Date(),
			precio_total: 1000,
			...valores
		})
		.returning();
	return pedido;
}

export async function crearLineaDePrueba(
	tx: Tx,
	pedido_id: number,
	valores: Partial<typeof lineas_pedido.$inferInsert> = {}
) {
	const [linea] = await tx
		.insert(lineas_pedido)
		.values({
			pedido_id,
			descripcion_personalizada: `Pieza ${siguiente()}`,
			cantidad: 5,
			precio_unitario: 100,
			...valores
		})
		.returning();
	return linea;
}

export async function crearProductoDePrueba(tx: Tx) {
	const numero = siguiente();
	const [producto] = await tx
		.insert(productos)
		.values({ codigo: `P-${numero}`, nombre: `Producto ${numero}` })
		.returning();
	return producto;
}

export async function crearFacturaDePrueba(
	tx: Tx,
	contacto_id: number,
	valores: Partial<typeof facturas.$inferInsert> = {}
) {
	const numero = siguiente();
	const [factura] = await tx
		.insert(facturas)
		.values({
			tipo: 'FA',
			punto_venta: 1,
			numero,
			cae: '1',
			estado: 'autorizada',
			fecha: new Date(),
			contacto_id,
			receptor_razon_social: 'Banco',
			receptor_documento_tipo: 80,
			receptor_documento: '30541575231',
			receptor_condicion_iva: 'responsable_inscripto',
			total: 1000,
			...valores
		})
		.returning();
	return factura;
}

export async function cobrarFactura(
	tx: Tx,
	contacto_id: number,
	factura_id: number,
	importe: number,
	anulado = false
) {
	const [recibo] = await tx
		.insert(recibos)
		.values({ numero: siguiente(), contacto_id, fecha: new Date(), total: importe, anulado })
		.returning();
	await tx.insert(recibo_imputaciones).values({ recibo_id: recibo.id, factura_id, importe });
	return recibo;
}
