import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { command, form, query, requested } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { requireImportes, requirePermission, tienePermiso } from '#lib/server/auth/permissions.ts';
import { clavesAdjuntos, eliminarArchivos } from '#lib/modulos/adjuntos/adjuntos.server.ts';
import { cambiarMonedaTx, dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import { CambioMonedaSchema } from '#lib/modulos/ventas/moneda.schema.ts';
import { TIPOS_TRABAJO } from '#lib/modulos/ventas/trabajo.ts';
import { estadoPorSlug } from '#lib/server/estados.ts';
import { convertirEnPedido } from './conversion.server';
import { condicionesPorDefecto } from './condiciones.server';
import { actualizarEmpresa } from '#lib/server/empresa.ts';
import { CANALES_COTIZACION } from './canales';
import { CotizacionSchema, LineaCotizacionSchema } from './cotizaciones.schema';
import {
	agregarNota,
	asignar,
	borrarCotizacion,
	cambiarEstado,
	cambiarTipoTrabajo,
	cotizar,
	editarDatos,
	insertarCotizacion,
	nombreCliente
} from './cotizaciones.server';
import {
	getCotizacionById,
	getCotizaciones,
	getHistorialCotizacion,
	getNotasCotizacion
} from './cotizaciones-consultas.remote';
import { getInsumosVenta } from '../ventas/catalogo.remote';
import { es } from '#lib/modulos/cotizaciones/textos.ts';
import {
	combinar,
	notificar,
	participantesCotizacion,
	type PermisoDestino
} from '#lib/modulos/notificaciones/notificaciones.server.ts';
import { avisarPedidoNuevo } from '#lib/modulos/pedidos/avisos.server.ts';

const avisos = es.cotizaciones.notificaciones;

function refrescarCotizacion(id?: number) {
	getCotizaciones({ page: 1 }).refresh();
	if (id) getCotizacionById(id).refresh();
}

function refrescarConHistorial(id: number) {
	refrescarCotizacion(id);
	getHistorialCotizacion(id).refresh();
}

async function notificarCotizacion(
	cotizacionId: number,
	aviso: { titulo: string; mensaje: string; permiso?: PermisoDestino },
	actor: number
) {
	await notificar(
		combinar(await participantesCotizacion(cotizacionId), {
			permisos: aviso.permiso ? [aviso.permiso] : []
		}),
		{
			modulo: 'cotizacion',
			titulo: aviso.titulo,
			mensaje: aviso.mensaje,
			link: `/cotizaciones/${cotizacionId}`
		},
		{ actor }
	);
}

function avisoCambioEstado(
	estado: { slug: string; nombre: string },
	numero: string,
	cliente: string | null
) {
	if (estado.slug === 'lista_para_enviar') {
		return {
			titulo: avisos.listaParaEnviar.titulo,
			mensaje: avisos.listaParaEnviar.mensaje(numero, cliente ?? ''),
			permiso: { modulo: 'cotizaciones', accion: 'edit' }
		};
	}
	if (estado.slug === 'aprobada') {
		return {
			titulo: avisos.aprobada.titulo,
			mensaje: avisos.aprobada.mensaje(numero),
			permiso: { modulo: 'pedidos', accion: 'create' }
		};
	}
	return {
		titulo: avisos.estadoActualizado.titulo,
		mensaje: avisos.estadoActualizado.mensaje(numero, estado.nombre)
	};
}

export const agregarNotaCotizacion = command(
	v.object({
		cotizacion_id: v.number(),
		contenido: v.pipe(
			v.string(),
			v.trim(),
			v.minLength(1, 'Escribí una nota antes de agregarla'),
			v.maxLength(5000, 'La nota no puede superar los 5000 caracteres')
		)
	}),
	async ({ cotizacion_id, contenido }) => {
		const user = await requirePermission('cotizaciones', 'edit');
		await db.transaction((tx) => agregarNota(tx, cotizacion_id, user.id, contenido));

		await notificarCotizacion(
			cotizacion_id,
			{
				titulo: avisos.nuevaNota.titulo,
				mensaje: avisos.nuevaNota.mensaje(user.username, contenido)
			},
			user.id
		);
		getNotasCotizacion(cotizacion_id).refresh();
		return { success: true };
	}
);

export const crearCotizacion = form(CotizacionSchema, async (data) => {
	const user = await requirePermission('cotizaciones', 'create');
	const asignadaA = data.asignada_a || null;
	if (asignadaA && !(await tienePermiso(user, 'cotizaciones', 'edit'))) {
		error(403, 'No tenés permiso para asignar cotizaciones');
	}
	const [ingresada, asignada, dolar] = await Promise.all([
		estadoPorSlug('cotizacion', 'ingresada'),
		estadoPorSlug('cotizacion', 'asignada'),
		dolarBNA()
	]);

	const cotizacion = await db.transaction((tx) =>
		insertarCotizacion(tx, data, {
			usuarioId: user.id,
			ingresadaId: ingresada.id,
			asignadaId: asignada.id,
			tipoCambio: dolar?.venta ?? null
		})
	);

	if (asignadaA) {
		await notificarCotizacion(
			cotizacion.id,
			{ titulo: avisos.asignada.titulo, mensaje: avisos.asignada.mensaje(cotizacion.numero) },
			user.id
		);
	}
	refrescarCotizacion();
	return { cotizacionId: cotizacion.id };
});

export const asignarCotizacion = command(
	v.object({ cotizacion_id: v.number(), empleado_id: v.number() }),
	async ({ cotizacion_id, empleado_id }) => {
		const user = await requirePermission('cotizaciones', 'edit');
		const asignada = await estadoPorSlug('cotizacion', 'asignada');

		const numero = await db.transaction((tx) =>
			asignar(tx, cotizacion_id, empleado_id, user.id, asignada.id)
		);

		await notificarCotizacion(
			cotizacion_id,
			{ titulo: avisos.asignada.titulo, mensaje: avisos.asignada.mensaje(numero) },
			user.id
		);
		refrescarConHistorial(cotizacion_id);
		return { success: true };
	}
);

export const cotizarCotizacion = command(
	v.object({
		cotizacion_id: v.number(),
		validez_dias: v.pipe(v.number(), v.toMinValue(1)),
		precio_total: v.optional(v.pipe(v.number(), v.toMinValue(0))),
		descuento_global_porcentaje: v.optional(
			v.pipe(v.number(), v.minValue(0), v.maxValue(99.99)),
			0
		),
		incluir_iva: v.optional(v.boolean(), false),
		condiciones_pago: v.optional(v.pipe(v.string(), v.maxLength(1000))),
		lineas: v.pipe(v.array(LineaCotizacionSchema), v.minLength(1, 'Agregá al menos una línea'))
	}),
	async ({ cotizacion_id, lineas, ...totales }) => {
		await requirePermission('cotizaciones', 'edit');
		await requireImportes('cotizaciones');
		const creaInsumos = lineas.some((linea) => linea.nuevo_insumo);
		if (creaInsumos) await requirePermission('insumos', 'create');

		await db.transaction((tx) => cotizar(tx, cotizacion_id, lineas, totales));

		if (creaInsumos) getInsumosVenta({ documento: 'cotizaciones' }).refresh();
		getCotizacionById(cotizacion_id).refresh();
		return { success: true };
	}
);

export const cambiarEstadoCotizacion = command(
	v.object({
		cotizacion_id: v.number(),
		estado_destino_id: v.number(),
		comentario: v.optional(v.pipe(v.string(), v.trim()))
	}),
	async (cambio) => {
		const user = await requirePermission('cotizaciones', 'edit');
		const { cotizacion_id, comentario } = cambio;

		const { cotizacion, destino } = await db.transaction((tx) =>
			cambiarEstado(tx, cambio, user.id)
		);

		const cliente = await nombreCliente(db, cotizacion.contacto_id);
		const aviso = avisoCambioEstado(destino, cotizacion.numero_cotizacion, cliente);
		await notificarCotizacion(
			cotizacion_id,
			{
				...aviso,
				mensaje: comentario
					? `${aviso.mensaje}\n${avisos.comentarioEstado(comentario)}`
					: aviso.mensaje
			},
			user.id
		);

		refrescarConHistorial(cotizacion_id);
		return { success: true };
	}
);

export const convertirCotizacionAPedido = command(v.number(), async (cotizacionId) => {
	const user = await requirePermission('pedidos', 'create');
	const pedidoId = await db.transaction((tx) => convertirEnPedido(tx, cotizacionId, user.id));

	await avisarPedidoNuevo(pedidoId, user.id);
	refrescarCotizacion(cotizacionId);
	return { pedidoId };
});

export const eliminarCotizacion = command(v.number(), async (cotizacionId) => {
	await requirePermission('cotizaciones', 'delete');
	const claves = await clavesAdjuntos('cotizacion', cotizacionId);

	await db.transaction((tx) => borrarCotizacion(tx, cotizacionId));

	await eliminarArchivos(claves);
	await requested(getCotizaciones, 5).refreshAll();
	return { success: true };
});

export const cambiarMonedaCotizacion = command(CambioMonedaSchema, async (cambio) => {
	const user = await requirePermission('cotizaciones', 'edit');
	await requireImportes('cotizaciones');
	await db.transaction((tx) =>
		cambiarMonedaTx(tx, { ...cambio, documento: 'cotizacion' }, user.id)
	);
	refrescarConHistorial(cambio.id);
	return { success: true };
});

export const editarDatosCotizacion = command(
	v.object({
		id: v.number(),
		canal: v.picklist(Object.keys(CANALES_COTIZACION)),
		descripcion: v.pipe(v.string(), v.trim(), v.nonEmpty('Escribí la consulta'), v.maxLength(4000)),
		observaciones: v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(4000)))
	}),
	async (datos) => {
		const user = await requirePermission('cotizaciones', 'edit');
		await db.transaction((tx) => editarDatos(tx, datos, user.id));
		refrescarConHistorial(datos.id);
		return { success: true };
	}
);

export const cambiarTipoTrabajoCotizacion = command(
	v.object({ id: v.number(), tipo: v.picklist(TIPOS_TRABAJO) }),
	async ({ id, tipo }) => {
		const user = await requirePermission('cotizaciones', 'edit');
		await db.transaction((tx) => cambiarTipoTrabajo(tx, id, tipo, user.id));
		refrescarConHistorial(id);
		return { success: true };
	}
);

export const getCondicionesPorDefecto = query(async () => {
	await requirePermission('cotizaciones', 'view');
	return condicionesPorDefecto();
});

export const guardarCondicionesPorDefecto = command(
	v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty('Escribí las condiciones de pago'),
		v.maxLength(1000, 'Máximo 1000 caracteres')
	),
	async (texto) => {
		await requirePermission('cotizaciones', 'edit');
		await actualizarEmpresa({ condiciones_cotizacion: texto });
		getCondicionesPorDefecto().refresh();
		return { success: true };
	}
);
