export const DIAS_PRUEBA = 14;
export const DIAS_GRACIA = 7;
const DIA_MS = 86_400_000;

export const ESTADOS_SUSCRIPCION = [
	'prueba',
	'pendiente',
	'activa',
	'pausada',
	'cancelada'
] as const;
export type EstadoSuscripcion = (typeof ESTADOS_SUSCRIPCION)[number];
export type Facturacion = 'suscripcion' | 'exenta';

export type DatosAcceso = {
	facturacion: Facturacion;
	estado: EstadoSuscripcion | null;
	prueba_hasta: Date | null;
	pagado_hasta: Date | null;
};

export type Acceso =
	| { tipo: 'libre' }
	| { tipo: 'vigente'; hasta: Date }
	| { tipo: 'gracia'; hasta: Date; bloqueaEl: Date }
	| { tipo: 'bloqueada'; hasta: Date | null };

export const sumarDias = (fecha: Date, dias: number) => new Date(fecha.getTime() + dias * DIA_MS);

export function sumarMes(fecha: Date) {
	const resultado = new Date(fecha);
	const dia = resultado.getUTCDate();
	resultado.setUTCDate(1);
	resultado.setUTCMonth(resultado.getUTCMonth() + 1);
	const ultimo = new Date(
		Date.UTC(resultado.getUTCFullYear(), resultado.getUTCMonth() + 1, 0)
	).getUTCDate();
	resultado.setUTCDate(Math.min(dia, ultimo));
	return resultado;
}

const ultima = (...fechas: (Date | null | undefined)[]) =>
	fechas.reduce<Date | null>(
		(mayor, fecha) => (fecha && (!mayor || fecha > mayor) ? fecha : mayor),
		null
	);

export function accesoSuscripcion(datos: DatosAcceso, ahora = new Date()): Acceso {
	if (datos.facturacion === 'exenta' || !datos.estado) return { tipo: 'libre' };
	const hasta = ultima(datos.prueba_hasta, datos.pagado_hasta);
	if (!hasta) return { tipo: 'bloqueada', hasta: null };
	if (ahora <= hasta) return { tipo: 'vigente', hasta };
	const bloqueaEl = sumarDias(hasta, DIAS_GRACIA);
	if (ahora <= bloqueaEl) return { tipo: 'gracia', hasta, bloqueaEl };
	return { tipo: 'bloqueada', hasta };
}

export function pagadoHastaTrasCobro(
	actual: { prueba_hasta: Date | null; pagado_hasta: Date | null },
	ahora = new Date()
) {
	return sumarMes(ultima(ahora, actual.prueba_hasta, actual.pagado_hasta)!);
}

export const ESTADO_POR_MP: Record<string, EstadoSuscripcion> = {
	pending: 'pendiente',
	authorized: 'activa',
	paused: 'pausada',
	cancelled: 'cancelada',
	canceled: 'cancelada'
};
