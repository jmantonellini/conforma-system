import { error } from '@sveltejs/kit';
import { and, eq, or, type SQL } from 'drizzle-orm';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	cotizaciones,
	empleados,
	pedidos,
	recepciones_pieza,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { aplicarFleteRecepcion, type DocumentoFlete } from './flete.server';

export type DuenoRecepcion = { cotizacionId?: number | null; pedidoId?: number | null };

export async function buscarRecepcion({ cotizacionId, pedidoId }: DuenoRecepcion) {
	const condiciones = [
		cotizacionId && eq(recepciones_pieza.cotizacion_id, cotizacionId),
		pedidoId && eq(recepciones_pieza.pedido_id, pedidoId)
	].filter((condicion): condicion is SQL => Boolean(condicion));
	if (!condiciones.length) return null;
	const [recepcion] = await db
		.select({
			id: recepciones_pieza.id,
			cotizacion_id: recepciones_pieza.cotizacion_id,
			pedido_id: recepciones_pieza.pedido_id,
			fecha_recepcion: recepciones_pieza.fecha_recepcion,
			llego_por: recepciones_pieza.llego_por,
			numero_guia: recepciones_pieza.numero_guia,
			estado_pieza: recepciones_pieza.estado_pieza,
			flete_pagado: recepciones_pieza.flete_pagado,
			recibido_por: empleados.nombre,
			usuario: usuarios.username
		})
		.from(recepciones_pieza)
		.leftJoin(usuarios, eq(usuarios.id, recepciones_pieza.recibido_por))
		.leftJoin(empleados, eq(empleados.id, usuarios.empleado_id))
		.where(or(...condiciones))
		.limit(1);
	if (!recepcion) return null;
	const { usuario, ...datos } = recepcion;
	return { ...datos, recibido_por: datos.recibido_por ?? usuario };
}

export async function recepcionDeEntidadTx(
	tx: Tx,
	recepcionId: number,
	columna: typeof recepciones_pieza.cotizacion_id | typeof recepciones_pieza.pedido_id,
	entidadId: number
) {
	const [previa] = await tx
		.select({ flete: recepciones_pieza.flete_pagado })
		.from(recepciones_pieza)
		.where(and(eq(recepciones_pieza.id, recepcionId), eq(columna, entidadId)))
		.for('update');
	if (!previa) error(404, 'Recepción no encontrada');
	return previa;
}

export async function guardarRecepcionTx(
	tx: Tx,
	{
		tipo,
		entidad_id,
		recepcion_id,
		fecha_recepcion,
		llego_por,
		numero_guia,
		estado_pieza,
		flete_pagado
	}: {
		tipo: 'cotizacion' | 'pedido';
		entidad_id: number;
		recepcion_id?: number;
		fecha_recepcion: string;
		llego_por: string;
		numero_guia: string;
		estado_pieza: string;
		flete_pagado: number | null | '';
	},
	{
		usuarioId,
		cargaFlete,
		puedeSumarFlete
	}: {
		usuarioId: number;
		cargaFlete: boolean;
		puedeSumarFlete: (tipo: DocumentoFlete['tipo']) => Promise<boolean>;
	}
) {
	const tabla = tipo === 'cotizacion' ? cotizaciones : pedidos;
	const columna =
		tipo === 'cotizacion' ? recepciones_pieza.cotizacion_id : recepciones_pieza.pedido_id;
	const valores = {
		fecha_recepcion: fechaDesdeInput(fecha_recepcion),
		llego_por: llego_por || null,
		numero_guia: numero_guia || null,
		estado_pieza,
		...(cargaFlete && { flete_pagado: flete_pagado || null })
	};
	let flete = null as Awaited<ReturnType<typeof aplicarFleteRecepcion>>;
	const [entidad] = await tx
		.select({ id: tabla.id })
		.from(tabla)
		.where(eq(tabla.id, entidad_id))
		.for('update');
	if (!entidad)
		error(404, tipo === 'cotizacion' ? 'Cotización no encontrada' : 'Pedido no encontrado');

	let fleteAnterior: number | null = null;
	if (recepcion_id) {
		const previa = await recepcionDeEntidadTx(tx, recepcion_id, columna, entidad_id);
		fleteAnterior = previa.flete;
		await tx.update(recepciones_pieza).set(valores).where(eq(recepciones_pieza.id, recepcion_id));
	} else {
		const [existente] = await tx
			.select({ id: recepciones_pieza.id })
			.from(recepciones_pieza)
			.where(eq(columna, entidad_id));
		if (existente) error(409, 'La pieza ya tiene una recepción registrada');
		await tx.insert(recepciones_pieza).values({
			...valores,
			[columna.name]: entidad_id,
			recibido_por: usuarioId
		});
	}

	const fleteNuevo = cargaFlete ? (flete_pagado ?? 0) : (fleteAnterior ?? 0);
	if ((fleteAnterior ?? 0) !== fleteNuevo) {
		flete = await aplicarFleteRecepcion(tx, { tipo, id: entidad_id }, fleteNuevo || null);
		if (flete) {
			if (!(await puedeSumarFlete(flete.documento.tipo)))
				error(403, 'No tenés permiso para sumar el flete al trabajo');
			await registrarAuditoria(tx, {
				entidad: flete.documento.tipo,
				entidadId: flete.documento.id,
				usuarioId,
				accion: 'recepcion',
				detalle: flete.detalle
			});
		}
	}

	await registrarAuditoria(tx, {
		entidad: tipo,
		entidadId: entidad_id,
		usuarioId,
		accion: 'recepcion',
		detalle: [
			llego_por && `Llegó por ${llego_por}`,
			numero_guia && `guía ${numero_guia}`,
			estado_pieza
		]
			.filter(Boolean)
			.join(' · ')
	});
	return flete;
}
