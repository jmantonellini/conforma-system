import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
import { marcarEntregado } from './envios.remote.ts';

export const confirmarEntrega = (envio: { id: number; transportista: string }) =>
	confirmarYEjecutar({
		titulo: 'Marcar entregado',
		mensaje: `¿Confirmar que se entregó el envío de ${envio.transportista}?`,
		accion: 'Marcar entregado',
		peligro: false,
		ejecutar: () => marcarEntregado(String(envio.id)),
		exito: 'Envío marcado como entregado'
	});
