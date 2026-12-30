export const ORDEN_EMPLEADOS = ['nombre', 'legajo', 'departamento', 'puesto', 'ingreso'] as const;

export const ESTADOS_EMPLEADO = ['bajas', 'todos'] as const;

export const TIPOS_ESTRUCTURA = ['departamentos', 'puestos'] as const;
export type TipoEstructura = (typeof TIPOS_ESTRUCTURA)[number];

export const MOTIVOS_BAJA = [
	'Renuncia',
	'Despido',
	'Fin de contrato',
	'Período de prueba',
	'Jubilación',
	'Abandono de trabajo'
] as const;

export const nombreCompleto = (persona: { nombre: string; apellido: string }) =>
	`${persona.nombre} ${persona.apellido}`.trim();
