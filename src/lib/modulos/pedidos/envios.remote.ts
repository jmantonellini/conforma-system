import { avisarEnvio } from './avisos.server';
import * as v from 'valibot';
import { query, form, command } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { getHistorialPedido, getPedidoById } from './pedidos.remote';
import { despacharPedidoTx } from './despacho.server';
import { describirContenido, entregarEnvio, enviosDePedido, listarEnvios } from './envios.server';
import { activarOCrearTransportista } from './transportistas.server';
import { getNombresTransportistas, getTransportistasGestion } from './transportistas.remote';

export const getEnvios = query(
	v.object({
		estado: v.optional(v.picklist(['entregado', 'preparado', 'despachado'])),
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1),
		limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
	}),
	async ({ estado, page, limit }) => {
		await requirePermission('envios', 'view');
		return listarEnvios(db, { estado, page, limit });
	}
);

export const getEnviosByPedido = query(v.number(), async (pedidoId) => {
	await requirePermission('envios', 'view');
	return enviosDePedido(db, pedidoId);
});

const EnvioSchema = v.object({
	pedido_id: v.pipe(v.string(), v.transform(Number), v.number()),
	transportista: v.pipe(v.string(), v.trim(), v.nonEmpty('Indicá el transportista')),
	numero_guia: v.optional(v.pipe(v.string(), v.trim())),
	cantidad_bultos: v.optional(v.number(), 1),
	observaciones: v.optional(v.pipe(v.string(), v.trim())),
	lineas: v.optional(
		v.array(
			v.object({
				linea_pedido_id: v.pipe(v.union([v.string(), v.number()]), v.toNumber(), v.integer()),
				cantidad: v.optional(
					v.pipe(
						v.union([v.string(), v.number()]),
						v.transform((valor) => (valor === '' ? 0 : Number(valor))),
						v.number('Cantidad inválida'),
						v.integer('Cantidad inválida'),
						v.minValue(0, 'Cantidad inválida')
					),
					0
				)
			})
		),
		[]
	)
});

const refrescarCachesEnvio = async (pedidoId?: number) => {
	await Promise.all([
		getEnvios({ page: 1 }).refresh(),
		...(pedidoId ? [getEnviosByPedido(pedidoId).refresh()] : [])
	]);
};

export const crearEnvio = form(EnvioSchema, async (data) => {
	const user = await requirePermission('envios', 'edit');
	const transportista = await activarOCrearTransportista(db, data.transportista);
	if (transportista.creado) {
		getNombresTransportistas().refresh();
		getTransportistasGestion().refresh();
	}
	const resultado = await db.transaction((tx) =>
		despacharPedidoTx(tx, { ...data, transportista_id: transportista.id }, user.id)
	);

	await avisarEnvio(data.pedido_id, false, user.id, {
		parcial: !resultado.completo,
		contenido: describirContenido(resultado.contenido)
	});
	await refrescarCachesEnvio(data.pedido_id);
	getHistorialPedido(data.pedido_id).refresh();
	getPedidoById(data.pedido_id).refresh();

	return { success: true };
});

export const marcarEntregado = command(
	v.pipe(v.string(), v.transform(Number), v.number()),
	async (envioId) => {
		const user = await requirePermission('envios', 'edit');
		const pedidoId = await entregarEnvio(db, envioId);

		if (pedidoId) await avisarEnvio(pedidoId, true, user.id);
		await refrescarCachesEnvio(pedidoId ?? undefined);
		if (pedidoId) getHistorialPedido(pedidoId).refresh();
		return { success: true };
	}
);
