import { fechaInput } from '#lib/utils/fechas.ts';

export const fechaIngresoInicial = (
	empleado: { fecha_ingreso: Date | string | null } | null,
	ahora = new Date()
) =>
	empleado?.fecha_ingreso
		? new Date(empleado.fecha_ingreso).toISOString().slice(0, 10)
		: empleado
			? ''
			: fechaInput(ahora);
