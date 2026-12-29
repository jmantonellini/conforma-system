import * as v from 'valibot';
import { command, form, query, requested } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import {
	requirePermission,
	tienePermiso,
	usuarioDeSesion,
	veImportesSesion
} from '#lib/server/auth/permissions.ts';
import { consultarCuitARCA } from '#lib/server/integraciones/arca-padron.ts';
import {
	actualizarContactoTx,
	contactoPorId,
	crearContactoRapidoTx,
	crearContactoTx,
	desactivarContacto,
	hayContactosConCuit,
	importarContactosTx,
	listarContactos,
	listarContactosCliente,
	pedidosDeContacto,
	proveedoresConContacto,
	sinCuentaComercial
} from '#lib/modulos/contactos/contactos.server.ts';
import {
	ContactoRapidoSchema,
	ContactoSchema,
	ContactoUpdateSchema,
	ImportarContactosSchema
} from './contactos.schema';
import { esCuitValido } from '#lib/utils/cuit.ts';
import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

export const obtenerDatosCuitARCA = query(
	v.pipe(v.string(), v.check(esCuitValido, 'Ingresá un CUIT válido de 11 dígitos')),
	async (cuit) => {
		await requirePermission('contactos', 'create');
		return consultarCuitARCA(cuit);
	}
);

export const crearContactoRapido = command(ContactoRapidoSchema, async (datos) => {
	await requirePermission('contactos', 'create');
	const contacto = await db.transaction((tx) => crearContactoRapidoTx(tx, datos));
	if (!contacto.reutilizado) {
		obtenerContactos({}).refresh();
		obtenerContactosCliente({}).refresh();
	}
	return contacto;
});

export const obtenerContactos = query(
	v.optional(
		v.object({
			search: v.optional(v.string()),
			rol: v.optional(v.picklist(['todos', 'distribuidor', 'cliente', 'proveedor']), 'todos'),
			sort: v.optional(v.picklist(['razon_social', 'cuit', 'email', 'created_at']), 'razon_social'),
			direction: v.optional(v.picklist(['asc', 'desc']), 'asc'),
			page: v.optional(v.pipe(v.number(), v.toMinValue(1)), 1),
			limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(100)), 50)
		}),
		{}
	),
	async (filtros) => listarContactos(db, filtros, await veImportesSesion('contactos'))
);

async function veCuentaEnPedidos() {
	const user = await usuarioDeSesion();
	if (!user) return false;
	return (
		(await tienePermiso(user, 'contactos', 'importes')) ||
		(await tienePermiso(user, 'pedidos', 'importes')) ||
		(await tienePermiso(user, 'pedidos', 'create'))
	);
}

export const obtenerContactosCliente = query(
	v.object({
		search: v.optional(v.string()),
		limit: v.optional(v.number()),
		soloDistribuidores: v.optional(v.boolean(), false)
	}),
	async ({ search, limit, soloDistribuidores }) => {
		const [resultado, visible] = await Promise.all([
			listarContactosCliente({ search, limit, soloDistribuidores }),
			veCuentaEnPedidos()
		]);
		return { ...resultado, data: sinCuentaComercial(resultado.data, visible) };
	}
);

export const obtenerProveedores = query(async () => proveedoresConContacto(db));

export const crearContacto = form(ContactoSchema, async (data) => {
	await requirePermission('contactos', 'create');
	await db.transaction((tx) => crearContactoTx(tx, data));
	obtenerContactos({}).refresh();
	obtenerProveedores().refresh();
	redirect(303, resolve('contactos'));
});

export const importarContactos = command(ImportarContactosSchema, async (filas) => {
	await requirePermission('contactos', 'create');
	if (
		await hayContactosConCuit(
			db,
			filas.map((fila) => fila.cuit)
		)
	) {
		await requirePermission('contactos', 'edit');
	}
	await db.transaction((tx) => importarContactosTx(tx, filas));
	obtenerContactos({}).refresh();
	obtenerContactosCliente({}).refresh();
	obtenerProveedores().refresh();
	return { success: true, cantidad: filas.length };
});

export const actualizarContacto = form(ContactoUpdateSchema, async (data) => {
	const user = await requirePermission('contactos', 'edit');
	const conImportes = await tienePermiso(user, 'contactos', 'importes');
	const actualizado = await db.transaction((tx) => actualizarContactoTx(tx, data, conImportes));
	obtenerContactos({}).refresh();
	obtenerContactosCliente({}).refresh();
	obtenerProveedores().refresh();
	return actualizado;
});

export const eliminarContacto = command(v.number(), async (id) => {
	await requirePermission('contactos', 'delete');
	await desactivarContacto(db, id);
	await requested(obtenerContactos, 5).refreshAll();
	return { success: true };
});

export const obtenerContactoPorId = query(v.number(), async (id) => {
	const user = await requirePermission('contactos', 'view');
	return contactoPorId(db, id, await tienePermiso(user, 'contactos', 'importes'));
});

export const obtenerPedidosContacto = query(v.number(), async (contactoId) => {
	const user = await requirePermission('contactos', 'view');
	return pedidosDeContacto(db, contactoId, await tienePermiso(user, 'contactos', 'importes'));
});
