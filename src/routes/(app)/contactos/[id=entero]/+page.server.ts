import {
	obtenerContactoPorId,
	obtenerPedidosContacto
} from '#lib/modulos/contactos/contactos.remote.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const contactoId = params.id;
	const [contacto, pedidos] = await Promise.all([
		obtenerContactoPorId(contactoId),
		obtenerPedidosContacto(contactoId)
	]);
	return { contacto, pedidos };
};
