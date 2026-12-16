import { error } from '@sveltejs/kit';
import { command } from '$app/server';
import { and, eq, inArray } from 'drizzle-orm';
import * as v from 'valibot';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { db } from '#lib/server/db/index.ts';
import { movimientos_fondos } from '#lib/server/db/schema/index.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { conciliarMovimientoTx, cuentaActiva, registrarMovimientoTx } from './tesoreria.server';
import {
	getCuentas,
	getMovimientos,
	getResumenCheques,
	getUltimosMovimientos
} from './tesoreria.remote';
import { ETIQUETA_MOVIMIENTO } from './tipos';

const TIPOS_NUEVOS = ['ingreso', 'egreso', 'gasto_bancario', 'ajuste'] as const;

const LineaSchema = v.object({
	referencia: v.pipe(v.string(), v.minLength(1), v.maxLength(300)),
	fecha: v.pipe(v.string(), v.isoDate()),
	descripcion: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(300)),
	importe: v.pipe(
		v.number(),
		v.finite(),
		v.check((n) => n !== 0, 'Importe en cero')
	),
	accion: v.picklist(['conciliar', 'crear']),
	movimiento_id: v.optional(v.number()),
	tipo: v.optional(v.picklist(TIPOS_NUEVOS))
});

const AplicarSchema = v.object({
	cuenta_id: v.number(),
	lineas: v.pipe(v.array(LineaSchema), v.minLength(1), v.maxLength(5000))
});

export const aplicarExtracto = command(AplicarSchema, async (data) => {
	const user = await requirePermission('finanzas', 'edit');
	const resultado = await db.transaction(async (tx) => {
		const cuenta = await cuentaActiva(tx, data.cuenta_id);
		if (cuenta.tipo === 'caja') error(400, 'Los extractos se importan en cuentas de banco');

		const existentes = new Set(
			(
				await tx
					.select({ referencia: movimientos_fondos.referencia_extracto })
					.from(movimientos_fondos)
					.where(
						and(
							eq(movimientos_fondos.cuenta_id, cuenta.id),
							inArray(
								movimientos_fondos.referencia_extracto,
								data.lineas.map((l) => l.referencia)
							)
						)
					)
			).map((fila) => fila.referencia)
		);

		const ids = data.lineas.flatMap((l) =>
			l.accion === 'conciliar' && l.movimiento_id ? [l.movimiento_id] : []
		);
		if (new Set(ids).size !== ids.length) error(400, 'Un movimiento quedó elegido para dos líneas');
		const movimientos = new Map(
			(ids.length
				? await tx
						.select()
						.from(movimientos_fondos)
						.where(inArray(movimientos_fondos.id, ids))
						.for('update')
				: []
			).map((m) => [m.id, m])
		);

		let conciliados = 0;
		let creados = 0;
		let repetidos = 0;
		for (const linea of data.lineas) {
			if (existentes.has(linea.referencia)) {
				repetidos++;
				continue;
			}
			const fecha = fechaDesdeInput(linea.fecha);
			if (linea.accion === 'conciliar') {
				const movimiento = linea.movimiento_id ? movimientos.get(linea.movimiento_id) : undefined;
				if (!movimiento || movimiento.cuenta_id !== cuenta.id) {
					error(400, `El movimiento elegido para "${linea.descripcion}" no es de esta cuenta`);
				}
				if (movimiento.conciliado) {
					error(400, `"${movimiento.descripcion}" ya estaba conciliado: volvé a leer el extracto`);
				}
				if (Math.round(movimiento.importe * 100) !== Math.round(linea.importe * 100)) {
					error(400, `El importe de "${linea.descripcion}" no coincide con el movimiento elegido`);
				}
				await conciliarMovimientoTx(tx, movimiento, fecha, linea.referencia);
				conciliados++;
				continue;
			}
			const tipo = linea.tipo ?? (linea.importe > 0 ? 'ingreso' : 'egreso');
			if (tipo === 'ingreso' && linea.importe < 0)
				error(400, `"${linea.descripcion}" es un débito: no puede ser un ingreso`);
			if ((tipo === 'egreso' || tipo === 'gasto_bancario') && linea.importe > 0) {
				error(
					400,
					`"${linea.descripcion}" es un crédito: no puede ser ${ETIQUETA_MOVIMIENTO[tipo].toLowerCase()}`
				);
			}
			const creadoId = await registrarMovimientoTx(tx, {
				cuenta,
				fecha,
				importe: redondearPrecio(linea.importe),
				tipo,
				descripcion: linea.descripcion,
				usuarioId: user.id,
				conciliado: true
			});
			await tx
				.update(movimientos_fondos)
				.set({ referencia_extracto: linea.referencia })
				.where(eq(movimientos_fondos.id, creadoId));
			creados++;
		}
		return { cuenta_id: cuenta.id, conciliados, creados, repetidos };
	});
	await Promise.all([
		getCuentas().refresh(),
		getUltimosMovimientos().refresh(),
		getMovimientos({ cuenta_id: resultado.cuenta_id }).refresh(),
		getResumenCheques().refresh()
	]);
	return resultado;
});
