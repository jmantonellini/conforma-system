import { error } from '@sveltejs/kit';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { Tx } from '#lib/server/db/index.ts';
import {
	depositos,
	insumo_presentaciones,
	insumo_proveedores,
	insumos,
	nombreInsumo,
	orden_compra_lineas,
	ordenes_compra,
	proveedores,
	reglas_reposicion,
	unidadInsumo
} from '#lib/server/db/schema/index.ts';
import { convertirPrecio } from '#lib/modulos/insumos/presentaciones.ts';
import { esProveedorHabitual } from '#lib/modulos/insumos/proveedores.server.ts';
import { bultosPara, redondearCantidad } from '#lib/modulos/insumos/reposicion.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import { siguienteCorrelativo } from '#lib/server/db/numeracion.ts';
import { formatearOrdenCompra } from './tipos';

export async function crearOrdenesReposicionTx(
	tx: Tx,
	items: { regla_id: number; insumo_id: number; cantidad: number }[],
	{
		usuario_id,
		empleado_id,
		tipoCambio
	}: { usuario_id: number; empleado_id: number | null; tipoCambio: number | null }
) {
	const filas = await tx
		.select({
			regla_id: reglas_reposicion.id,
			insumo_id: insumos.id,
			codigo: insumos.codigo,
			nombre: nombreInsumo,
			unidad: unidadInsumo,
			costo: insumos.costo_unitario,
			flete: insumos.flete_porcentaje,
			deposito: { id: depositos.id, nombre: depositos.nombre, direccion: depositos.direccion },
			proveedor_id: proveedores.id,
			condiciones: proveedores.condiciones_pago,
			codigo_proveedor: insumo_proveedores.codigo_proveedor,
			ultimo_precio: insumo_proveedores.ultimo_precio,
			moneda: insumo_proveedores.moneda,
			presentacion: {
				id: insumo_presentaciones.id,
				nombre: insumo_presentaciones.nombre,
				factor: insumo_presentaciones.factor
			}
		})
		.from(reglas_reposicion)
		.innerJoin(
			depositos,
			and(eq(depositos.id, reglas_reposicion.deposito_id), eq(depositos.activo, true))
		)
		.innerJoin(
			insumos,
			and(
				or(
					eq(reglas_reposicion.insumo_id, insumos.id),
					eq(reglas_reposicion.grupo_id, insumos.grupo_reposicion_id)
				),
				eq(insumos.activo, true)
			)
		)
		.leftJoin(insumo_proveedores, esProveedorHabitual)
		.leftJoin(
			proveedores,
			and(eq(proveedores.id, insumo_proveedores.proveedor_id), eq(proveedores.activo, true))
		)
		.leftJoin(
			insumo_presentaciones,
			and(
				eq(insumo_presentaciones.id, insumo_proveedores.presentacion_id),
				eq(insumo_presentaciones.activo, true)
			)
		)
		.where(
			inArray(
				reglas_reposicion.id,
				items.map((item) => item.regla_id)
			)
		);

	type Fila = (typeof filas)[number];
	const ordenes = new Map<string, { fila: Fila; lineas: Map<number, [Fila, number]> }>();
	for (const item of items) {
		const fila = filas.find((f) => f.regla_id === item.regla_id && f.insumo_id === item.insumo_id);
		if (!fila) error(400, 'Los mínimos y máximos cambiaron. Volvé a cargar la pantalla');
		if (!fila.proveedor_id) error(400, `${fila.codigo} no tiene un proveedor habitual activo`);
		const clave = [fila.proveedor_id, fila.deposito.id, fila.moneda].join('-');
		const orden = ordenes.get(clave) ?? { fila, lineas: new Map() };
		const previa = orden.lineas.get(fila.insumo_id)?.[1] ?? 0;
		orden.lineas.set(fila.insumo_id, [fila, previa + item.cantidad]);
		ordenes.set(clave, orden);
	}

	const creadas: { id: number; codigo: string }[] = [];
	for (const { fila, lineas } of ordenes.values()) {
		const moneda = fila.moneda ?? 'ARS';
		const renglones = Array.from(lineas.values(), ([linea, cantidad], posicion) => {
			const factor = linea.presentacion?.factor ?? 1;
			const precioBase =
				linea.ultimo_precio ??
				convertirPrecio(linea.costo / (1 + linea.flete / 100), 'USD', moneda, tipoCambio) ??
				0;
			return {
				posicion,
				insumo_id: linea.insumo_id,
				presentacion_id: linea.presentacion?.id ?? null,
				factor,
				descripcion: linea.nombre,
				codigo_proveedor: linea.codigo_proveedor,
				unidad: linea.presentacion?.nombre ?? linea.unidad,
				cantidad: bultosPara(cantidad, factor),
				precio_unitario: redondearCantidad(precioBase * factor)
			};
		});
		const numero = await siguienteCorrelativo(tx, 'ordenes_compra');
		const [orden] = await tx
			.insert(ordenes_compra)
			.values({
				numero,
				proveedor_id: fila.proveedor_id!,
				moneda,
				condiciones: fila.condiciones,
				deposito_id: fila.deposito.id,
				lugar_entrega: [fila.deposito.nombre, fila.deposito.direccion].filter(Boolean).join(', '),
				responsable_id: empleado_id,
				creada_por: usuario_id,
				total: redondearPrecio(renglones.reduce((s, l) => s + l.cantidad * l.precio_unitario, 0))
			})
			.returning({ id: ordenes_compra.id });
		await tx
			.insert(orden_compra_lineas)
			.values(renglones.map((renglon) => ({ ...renglon, orden_compra_id: orden.id })));
		creadas.push({ id: orden.id, codigo: formatearOrdenCompra(numero) });
	}
	return creadas;
}
