import * as v from 'valibot';
import { command, query, requested } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { historialAuditoria } from '#lib/server/auditoria.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { direction } from '#lib/server/listados.ts';
import { listarAdjuntosRelacionados } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { eliminarEstructuraTx, guardarEstructuraTx, listarEstructura } from './estructura.server';
import {
	BajaSchema,
	EmpleadoPersonalSchema,
	EstructuraSchema,
	ReingresoSchema,
	idSchema
} from './personal.schema';
import {
	darDeBajaTx,
	guardarEmpleadoTx,
	listarEmpleados,
	obtenerEmpleado,
	opcionesPersonal,
	personasACargo,
	reincorporarTx
} from './personal.server';
import { ESTADOS_EMPLEADO, ORDEN_EMPLEADOS, TIPOS_ESTRUCTURA } from './tipos';

export const getEmpleadosPersonal = query(
	v.object({
		search: v.optional(v.string()),
		estado: v.optional(v.picklist(ESTADOS_EMPLEADO)),
		sedes: v.optional(v.array(idSchema)),
		departamentos: v.optional(v.array(idSchema)),
		puestos: v.optional(v.array(idSchema)),
		zonas: v.optional(v.array(v.string())),
		ingreso: v.optional(v.string()),
		sort: v.optional(v.picklist(ORDEN_EMPLEADOS)),
		direction,
		page: v.optional(v.pipe(v.number(), v.minValue(1)), 1)
	}),
	async (filtros) => {
		await requirePermission('personal', 'view');
		return listarEmpleados(filtros);
	}
);

export const getOpcionesPersonal = query(async () => {
	await requirePermission('personal', 'view');
	return opcionesPersonal();
});

export const getFichaEmpleado = query(idSchema, async (id) => {
	await requirePermission('personal', 'view');
	const empleado = await obtenerEmpleado(id);
	const [aCargo, adjuntos, historial] = await Promise.all([
		personasACargo(id),
		listarAdjuntosRelacionados({ empleadoId: id }),
		historialAuditoria('empleado', [id])
	]);
	return { ...empleado, aCargo, adjuntos, historial };
});

export const guardarEmpleado = command(EmpleadoPersonalSchema, async (datos) => {
	const actor = await requirePermission('personal', datos.id ? 'edit' : 'create');
	const id = await db.transaction((tx) => guardarEmpleadoTx(tx, datos, actor));
	if (datos.id) await getFichaEmpleado(id).refresh();
	return { id };
});

export const darDeBaja = command(BajaSchema, async (datos) => {
	const actor = await requirePermission('personal', 'edit');
	if (datos.desactivar_usuario) await requirePermission('configuracion', 'edit');
	await db.transaction((tx) => darDeBajaTx(tx, datos, actor));
	await getFichaEmpleado(datos.id).refresh();
});

export const reincorporar = command(ReingresoSchema, async (datos) => {
	const actor = await requirePermission('personal', 'edit');
	if (datos.activar_usuario) await requirePermission('configuracion', 'edit');
	await db.transaction((tx) => reincorporarTx(tx, datos, actor));
	await getFichaEmpleado(datos.id).refresh();
});

const tipoEstructura = v.picklist(TIPOS_ESTRUCTURA);

export const getEstructura = query(tipoEstructura, async (tipo) => {
	await requirePermission('personal', 'view');
	return listarEstructura(tipo);
});

export const guardarEstructura = command(
	v.object({ tipo: tipoEstructura, datos: EstructuraSchema }),
	async ({ tipo, datos }) => {
		await requirePermission('personal', 'edit');
		await db.transaction((tx) => guardarEstructuraTx(tx, tipo, datos));
		await requested(getEstructura, 2).refreshAll();
	}
);

export const eliminarEstructura = command(
	v.object({ tipo: tipoEstructura, id: idSchema }),
	async ({ tipo, id }) => {
		await requirePermission('personal', 'edit');
		await db.transaction((tx) => eliminarEstructuraTx(tx, tipo, id));
		await requested(getEstructura, 2).refreshAll();
	}
);
