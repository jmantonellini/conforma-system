import { intentar } from '#lib/ui/acciones.ts';

export class Envio {
	activo = $state(false);

	async intentar(avisos: Omit<Parameters<typeof intentar>[0], 'pendiente'>, accion: () => unknown) {
		if (this.activo) return false;
		return intentar({ ...avisos, pendiente: (activo) => (this.activo = activo) }, accion);
	}
}
