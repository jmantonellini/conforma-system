import { requirePermission } from '#lib/server/auth/permissions.ts';
import { fechaExcel, respuestaExcel, type ColumnaExcel } from '#lib/server/excel.ts';
import { leerFiltrosEmpleados } from '#lib/modulos/personal/filtros.ts';
import { listarEmpleados } from '#lib/modulos/personal/personal.server.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import type { RequestHandler } from './$types';

type Fila = Awaited<ReturnType<typeof listarEmpleados>>['data'][number];

const COLUMNAS: ColumnaExcel<Fila>[] = [
	{ titulo: 'Legajo', valor: (e) => e.legajo, ancho: 10 },
	{ titulo: 'Apellido', valor: (e) => e.apellido, ancho: 20 },
	{ titulo: 'Nombre', valor: (e) => e.nombre, ancho: 20 },
	{ titulo: 'DNI', valor: (e) => e.dni, ancho: 12 },
	{
		titulo: 'Nacimiento',
		valor: (e) => fechaExcel(e.fecha_nacimiento),
		ancho: 11,
		fecha: true
	},
	{ titulo: 'Teléfono', valor: (e) => e.telefono, ancho: 16 },
	{ titulo: 'Email', valor: (e) => e.email, ancho: 26 },
	{ titulo: 'Dirección', valor: (e) => e.direccion, ancho: 30 },
	{ titulo: 'Sede', valor: (e) => e.sede, ancho: 18 },
	{ titulo: 'Departamento', valor: (e) => e.departamento, ancho: 18 },
	{ titulo: 'Puesto', valor: (e) => e.puesto, ancho: 18 },
	{ titulo: 'Responsable', valor: (e) => e.jefe, ancho: 22 },
	{ titulo: 'Zona', valor: (e) => e.zona, ancho: 14 },
	{ titulo: 'Convenio', valor: (e) => e.convenio, ancho: 18 },
	{ titulo: 'Categoría', valor: (e) => e.categoria, ancho: 18 },
	{ titulo: 'Horas semanales', valor: (e) => e.horas_semanales },
	{ titulo: 'Ingreso', valor: (e) => fechaExcel(e.fecha_ingreso), ancho: 11, fecha: true },
	{ titulo: 'Baja', valor: (e) => fechaExcel(e.fecha_baja), ancho: 11, fecha: true },
	{ titulo: 'Motivo de baja', valor: (e) => e.motivo_baja, ancho: 24 }
];

export const GET: RequestHandler = async ({ url }) => {
	await requirePermission('personal', 'view');
	const { data } = await listarEmpleados({
		...leerFiltrosEmpleados(url.searchParams),
		page: 1,
		limit: 20000
	});
	return respuestaExcel(`empleados-${fechaInput()}`, 'Empleados', data, COLUMNAS);
};
