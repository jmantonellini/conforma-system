import { obtenerEmpresa } from '#lib/server/empresa.ts';

export const CONDICIONES_PAGO_BASE = '50% de anticipo al aprobar, saldo contra entrega.';

export async function condicionesPorDefecto() {
	const empresa = await obtenerEmpresa();
	return empresa?.condiciones_cotizacion?.trim() || CONDICIONES_PAGO_BASE;
}
