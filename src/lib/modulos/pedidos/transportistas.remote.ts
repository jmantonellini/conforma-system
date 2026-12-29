import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requirePermission, requireAlguno, requireUsuario } from '#lib/server/auth/permissions.ts';
import { RETIRA_EN_FABRICA } from '#lib/modulos/ventas/trabajo.ts';
import {
	activarOCrearTransportista,
	esRetiraEnFabrica,
	fijarActivoTransportista,
	nombresTransportistas,
	renombrarTransportistaTx,
	transportistasGestion
} from './transportistas.server';

const NombreSchema = v.pipe(
	v.string(),
	v.trim(),
	v.nonEmpty('Escribí el nombre del transportista'),
	v.maxLength(100)
);

function refrescar() {
	getNombresTransportistas().refresh();
	getTransportistasGestion().refresh();
}

export const getNombresTransportistas = query(async () => {
	await requireUsuario('No autorizado');
	return nombresTransportistas(db);
});

export const getTransportistasGestion = query(async () => {
	await requirePermission('envios', 'view');
	return transportistasGestion(db);
});

export const agregarTransportista = command(NombreSchema, async (nombre) => {
	await requireAlguno(
		[
			['contactos', 'edit'],
			['contactos', 'create'],
			['pedidos', 'edit'],
			['envios', 'edit']
		],
		'No tenés permiso para agregar transportistas'
	);
	if (esRetiraEnFabrica(nombre)) return RETIRA_EN_FABRICA;
	const transportista = await activarOCrearTransportista(db, nombre);
	refrescar();
	return transportista.nombre;
});

export const renombrarTransportista = command(
	v.object({ id: v.pipe(v.number(), v.integer()), nombre: NombreSchema }),
	async ({ id, nombre }) => {
		await requirePermission('envios', 'edit');
		if (esRetiraEnFabrica(nombre)) error(400, `"${RETIRA_EN_FABRICA}" ya es una opción fija`);
		await db.transaction((tx) => renombrarTransportistaTx(tx, id, nombre));
		refrescar();
		return { success: true };
	}
);

export const cambiarActivoTransportista = command(
	v.object({ id: v.pipe(v.number(), v.integer()), activo: v.boolean() }),
	async ({ id, activo }) => {
		await requirePermission('envios', 'edit');
		await fijarActivoTransportista(db, id, activo);
		refrescar();
		return { success: true };
	}
);
