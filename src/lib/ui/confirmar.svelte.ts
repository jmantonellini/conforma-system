import { intentar } from '#lib/ui/acciones.ts';

type Pedido = {
	titulo: string;
	mensaje: string;
	accion?: string;
	peligro?: boolean;
};

class Confirmacion {
	pedido = $state<Pedido | null>(null);
	#resolver?: (confirmado: boolean) => void;

	pedir(pedido: Pedido) {
		this.#resolver?.(false);
		this.pedido = pedido;
		return new Promise<boolean>((resolver) => (this.#resolver = resolver));
	}

	responder(confirmado: boolean) {
		this.#resolver?.(confirmado);
		this.#resolver = undefined;
		this.pedido = null;
	}
}

export const confirmacion = new Confirmacion();

export const confirmar = (pedido: Pedido) => confirmacion.pedir(pedido);

export async function confirmarYEjecutar({
	ejecutar,
	exito,
	...pedido
}: Partial<Pedido> & { mensaje: string; ejecutar: () => Promise<unknown>; exito?: string }) {
	const confirmado = await confirmar({
		titulo: 'Eliminar',
		accion: 'Eliminar',
		peligro: true,
		...pedido
	});
	if (!confirmado) return false;
	return intentar({ exito, error: 'No se pudo completar la acción' }, ejecutar);
}
