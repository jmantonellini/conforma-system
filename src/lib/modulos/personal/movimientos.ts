import { sumarDias } from '#lib/utils/fechas.ts';

export type FilaPersonal = {
	id: number;
	empleado: string;
	departamento: string | null;
	puesto: string | null;
	ingreso: string | null;
	baja: string | null;
	motivo: string | null;
	activo: boolean;
};

type Rango = { desde: string; hasta: string };

const SIN_DEPARTAMENTO = 'Sin departamento';
const SIN_MOTIVO = 'Sin indicar';

const entre = (dia: string | null, { desde, hasta }: Rango) =>
	dia !== null && dia >= desde && dia <= hasta;

const estabaEl = (dia: string) => (fila: FilaPersonal) =>
	(fila.ingreso === null || fila.ingreso <= dia) &&
	(fila.baja === null ? fila.activo : fila.baja > dia);

export function movimientosPersonal(personal: FilaPersonal[], rango: Rango) {
	const altas = personal.filter((fila) => entre(fila.ingreso, rango));
	const bajas = personal.filter((fila) => entre(fila.baja, rango));
	const alCierre = personal.filter(estabaEl(rango.hasta));
	const alInicio = personal.filter(estabaEl(sumarDias(rango.desde, -1)));
	const promedio = (alInicio.length + alCierre.length) / 2;
	return {
		altas,
		bajas,
		plantel: alCierre.length,
		rotacion: promedio ? bajas.length / promedio : null
	};
}

export function porDepartamento(personal: FilaPersonal[], rango: Rango) {
	const nombre = (fila: FilaPersonal) => fila.departamento ?? SIN_DEPARTAMENTO;
	return [...Map.groupBy(personal, nombre)]
		.map(([departamento, filas]) => {
			const { altas, bajas, plantel } = movimientosPersonal(filas, rango);
			return { departamento, plantel, altas: altas.length, bajas: bajas.length };
		})
		.filter((fila) => fila.plantel || fila.altas || fila.bajas)
		.sort((a, b) => b.plantel - a.plantel || a.departamento.localeCompare(b.departamento));
}

export const porMotivo = (bajas: FilaPersonal[]) =>
	[...Map.groupBy(bajas, (fila) => fila.motivo ?? SIN_MOTIVO)]
		.map(([motivo, filas]) => ({ motivo, bajas: filas.length }))
		.sort((a, b) => b.bajas - a.bajas || a.motivo.localeCompare(b.motivo));
