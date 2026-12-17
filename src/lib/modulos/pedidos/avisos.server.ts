import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { contactos, pedidos } from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import {
	combinar,
	notificar,
	participantesPedido,
	type PermisoDestino
} from '#lib/modulos/notificaciones/notificaciones.server.ts';
import { formatearMoneda } from '#lib/utils/precios.ts';
import type { Moneda } from '#lib/utils/moneda.ts';
import { PEDIDO_SLUG } from './tipos';
import { entregaDelPedido } from './entrega.server';

const FALTA_ENTREGA = 'Faltan los datos de entrega: pedíselos al cliente.';

const PRODUCCION: PermisoDestino = { modulo: 'fabricacion', accion: 'create' };
const DESPACHO: PermisoDestino = { modulo: 'envios', accion: 'edit' };

async function datosPedido(pedidoId: number, ejecutor: Ejecutor) {
	const [pedido] = await ejecutor
		.select({
			numero: pedidos.numero_pedido,
			cliente: contactos.razon_social,
			moneda: pedidos.moneda
		})
		.from(pedidos)
		.leftJoin(contactos, eq(contactos.id, pedidos.contacto_id))
		.where(eq(pedidos.id, pedidoId));
	return pedido;
}

async function avisar(
	pedidoId: number,
	actor: number,
	armar: (pedido: {
		numero: string;
		cliente: string | null;
		moneda: 'USD' | 'ARS';
		faltaEntrega: boolean;
	}) => {
		titulo: string;
		mensaje: string;
	},
	{ permisos = [], ejecutor = db }: { permisos?: PermisoDestino[]; ejecutor?: Ejecutor } = {}
) {
	const pedido = await datosPedido(pedidoId, ejecutor);
	if (!pedido) return;
	const { faltan } = await entregaDelPedido(ejecutor, pedidoId);
	const contenido = armar({ ...pedido, faltaEntrega: faltan.length > 0 });
	const destinatarios = combinar(await participantesPedido(pedidoId, ejecutor), { permisos });
	await notificar(
		destinatarios,
		{ modulo: 'pedido', link: `/pedidos/${pedidoId}`, ...contenido },
		{ actor, ejecutor }
	);
}

export const avisarPedidoNuevo = (pedidoId: number, actor: number) =>
	avisar(
		pedidoId,
		actor,
		({ numero, cliente, faltaEntrega }) => ({
			titulo: `Nuevo pedido ${numero}`,
			mensaje: [
				`${cliente ?? 'Sin cliente'} · listo para planificar la producción.`,
				faltaEntrega && FALTA_ENTREGA
			]
				.filter(Boolean)
				.join(' ')
		}),
		{ permisos: [PRODUCCION] }
	);

export const avisarCambioEstadoPedido = (
	pedidoId: number,
	estado: { slug: string; nombre: string },
	actor: number,
	ejecutor: Ejecutor = db
) => {
	const listo = estado.slug === PEDIDO_SLUG.COMPLETADO;
	return avisar(
		pedidoId,
		actor,
		({ numero, cliente, faltaEntrega }) => ({
			titulo: listo ? `Pedido ${numero} listo para entregar` : `Pedido ${numero}: ${estado.nombre}`,
			mensaje: listo
				? [
						`Producción terminada. Coordiná la entrega con ${cliente ?? 'el cliente'}.`,
						faltaEntrega && FALTA_ENTREGA
					]
						.filter(Boolean)
						.join(' ')
				: `${cliente ?? 'Sin cliente'} · cambió a «${estado.nombre}».`
		}),
		{ permisos: listo ? [DESPACHO] : [], ejecutor }
	);
};

export const avisarPago = (pedidoId: number, monto: number, moneda: Moneda, actor: number) =>
	avisar(pedidoId, actor, ({ numero, cliente }) => ({
		titulo: `Pago registrado en ${numero}`,
		mensaje: `${formatearMoneda(monto, moneda)} de ${cliente ?? 'el cliente'}.`
	}));

export const avisarEnvio = (
	pedidoId: number,
	entregado: boolean,
	actor: number,
	{ parcial = false, contenido }: { parcial?: boolean; contenido?: string } = {}
) =>
	avisar(pedidoId, actor, ({ numero, cliente }) => ({
		titulo: entregado
			? `Pedido ${numero} entregado`
			: parcial
				? `Envío parcial del pedido ${numero}`
				: `Pedido ${numero} despachado`,
		mensaje: entregado
			? `${cliente ?? 'El cliente'} recibió el envío.`
			: [`Salió hacia ${cliente ?? 'el cliente'}.`, contenido].filter(Boolean).join(' ')
	}));
