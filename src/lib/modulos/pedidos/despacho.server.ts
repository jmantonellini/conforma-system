import type { Tx } from '#lib/server/db/index.ts';
import { envio_lineas, envios } from '#lib/server/db/schema/index.ts';
import { completarPedidoSiCorresponde } from '#lib/modulos/fabricacion/completar.server.ts';
import { fijarEntregaDelCliente } from './entrega.server';
import { bloquearPedidoTx, validarContenidoEnvio } from './envios.server';
import { activarOCrearTransportista } from './transportistas.server';

type Despacho = {
	pedido_id: number;
	transportista_id: number;
	numero_guia?: string;
	cantidad_bultos: number;
	observaciones?: string;
	lineas: { linea_pedido_id: number; cantidad: number }[];
};

export async function despacharPedidoTx(tx: Tx, data: Despacho, usuarioId: number) {
	await bloquearPedidoTx(tx, data.pedido_id);
	const validado = await validarContenidoEnvio(tx, data.pedido_id, data.lineas);
	await fijarEntregaDelCliente(tx, data.pedido_id);
	const [envio] = await tx
		.insert(envios)
		.values({
			pedido_id: data.pedido_id,
			transportista_id: data.transportista_id,
			numero_guia: data.numero_guia || null,
			cantidad_bultos: data.cantidad_bultos,
			observaciones: data.observaciones || null,
			fecha_envio: new Date(),
			estado: 'despachado'
		})
		.returning({ id: envios.id });
	if (validado.contenido.length) {
		await tx.insert(envio_lineas).values(
			validado.contenido.map((item) => ({
				envio_id: envio.id,
				linea_pedido_id: item.linea_pedido_id,
				cantidad: item.cantidad
			}))
		);
	}
	await completarPedidoSiCorresponde(tx, data.pedido_id, usuarioId);
	return validado;
}

export async function despacharConTransportistaTx(
	tx: Tx,
	data: Omit<Despacho, 'transportista_id'> & { transportista: string },
	usuarioId: number
) {
	const transportista = await activarOCrearTransportista(tx, data.transportista);
	const despacho = await despacharPedidoTx(
		tx,
		{ ...data, transportista_id: transportista.id },
		usuarioId
	);
	return { ...despacho, transportistaCreado: transportista.creado };
}
