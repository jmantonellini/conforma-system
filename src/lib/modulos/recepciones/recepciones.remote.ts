import * as v from 'valibot';
import { form, query } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { tienePermiso, requireAlguno } from '#lib/server/auth/permissions.ts';
import { parsearNumeroDecimal, redondearPrecio } from '#lib/utils/precios.ts';
import { buscarRecepcion, guardarRecepcionTx } from './recepciones.server';
import {
	getCotizacionById,
	getHistorialCotizacion
} from '#lib/modulos/cotizaciones/cotizaciones-consultas.remote.ts';
import { getHistorialPedido, getPedidoById } from '#lib/modulos/pedidos/pedidos.remote.ts';

const idOpcional = v.optional(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1))));

export const getRecepcion = query(
	v.object({ cotizacionId: idOpcional, pedidoId: idOpcional }),
	async (dueno) => {
		const user = await requireAlguno([
			['cotizaciones', 'view'],
			['pedidos', 'view'],
			['fabricacion', 'view']
		]);
		const recepcion = await buscarRecepcion(dueno);
		const modulo = dueno.pedidoId ? 'pedidos' : 'cotizaciones';
		if (!recepcion || (await tienePermiso(user, modulo, 'importes'))) return recepcion;
		return { ...recepcion, flete_pagado: null };
	}
);

function leerPesos(texto: string) {
	const limpio = texto.replace(/[$\s]/g, '');
	if (!limpio) return null;
	const sinMiles = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(limpio) ? limpio.replace(/\./g, '') : limpio;
	const numero = parsearNumeroDecimal(sinMiles);
	return numero !== null && numero >= 0 ? redondearPrecio(numero) : undefined;
}

const textoOpcional = v.optional(v.pipe(v.string(), v.trim(), v.maxLength(300)), '');

export const guardarRecepcion = form(
	v.object({
		tipo: v.picklist(['cotizacion', 'pedido']),
		entidad_id: v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(1)),
		recepcion_id: v.optional(v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(1))),
		fecha_recepcion: v.pipe(v.string(), v.isoDate('Indicá la fecha en que llegó')),
		llego_por: textoOpcional,
		numero_guia: textoOpcional,
		estado_pieza: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty('Describí cómo llegó la pieza: golpes, roturas, faltantes'),
			v.maxLength(2000)
		),
		flete_pagado: v.optional(
			v.pipe(
				v.string(),
				v.transform(leerPesos),
				v.check((valor) => valor !== undefined, 'Escribí el flete en pesos, por ejemplo 15000'),
				v.transform((valor) => valor ?? null)
			),
			''
		)
	}),
	async (data) => {
		const { tipo, entidad_id } = data;
		const user =
			tipo === 'cotizacion'
				? await requireAlguno([
						['cotizaciones', 'edit'],
						['cotizaciones', 'create']
					])
				: await requireAlguno([['pedidos', 'edit']]);
		const cargaFlete = await tienePermiso(
			user,
			tipo === 'cotizacion' ? 'cotizaciones' : 'pedidos',
			'importes'
		);

		const flete = await db.transaction((tx) =>
			guardarRecepcionTx(tx, data, {
				usuarioId: user.id,
				cargaFlete,
				puedeSumarFlete: async (destino) =>
					destino === 'pedido'
						? tienePermiso(user, 'pedidos', 'edit')
						: (await tienePermiso(user, 'cotizaciones', 'edit')) ||
							(await tienePermiso(user, 'cotizaciones', 'create'))
			})
		);
		if (tipo === 'cotizacion') getHistorialCotizacion(entidad_id).refresh();
		else getHistorialPedido(entidad_id).refresh();
		if (flete?.documento.tipo === 'pedido') {
			getPedidoById(flete.documento.id).refresh();
			getHistorialPedido(flete.documento.id).refresh();
		} else if (flete) getCotizacionById(flete.documento.id).refresh();
		return { success: true, flete: flete?.aviso ?? null };
	}
);
