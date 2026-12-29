import * as v from 'valibot';
import { command, form, requested } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission, tienePermiso, requireAlguno } from '#lib/server/auth/permissions.ts';
import { CamposEntregaSchema } from '#lib/modulos/ventas/entrega.schema.ts';
import { TIPOS_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';
import { cambiarTipoTrabajoTx, guardarEntregaTx } from './entrega.server';
import { getHistorialPedido, getPedidoById, getPedidos } from './pedidos.remote';

export const guardarEntregaPedido = form(
	v.object({
		pedido_id: v.pipe(v.string(), v.toNumber(), v.integer()),
		...CamposEntregaSchema,
		guardar_en_contacto: v.optional(v.boolean(), false)
	}),
	async ({ pedido_id, guardar_en_contacto, modalidad, ...campos }) => {
		await requirePermission('pedidos', 'view');
		const user = await requireAlguno(
			[
				['pedidos', 'edit'],
				['envios', 'edit']
			],
			'No tenés permiso para cambiar los datos de entrega'
		);
		await db.transaction((tx) =>
			guardarEntregaTx(
				tx,
				{ pedidoId: pedido_id, entrega: { ...campos, modalidad: modalidad || null } },
				{
					guardarEnContacto: guardar_en_contacto,
					puedeEditarContacto: () => tienePermiso(user, 'contactos', 'edit')
				},
				user.id
			)
		);

		getPedidoById(pedido_id).refresh();
		getHistorialPedido(pedido_id).refresh();
		requested(getPedidos, 1).refreshAll();
		return { success: true };
	}
);

export const cambiarTipoTrabajoPedido = command(
	v.object({ id: v.number(), tipo: v.picklist(TIPOS_TRABAJO) }),
	async ({ id, tipo }) => {
		const user = await requirePermission('pedidos', 'edit');
		await db.transaction((tx) => cambiarTipoTrabajoTx(tx, id, tipo, user.id));
		getPedidoById(id).refresh();
		getHistorialPedido(id).refresh();
		requested(getPedidos, 1).refreshAll();
		return { success: true };
	}
);
