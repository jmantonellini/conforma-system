import { error } from '@sveltejs/kit';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { depositos, empleados, facturas, lugares, sedes } from '#lib/server/db/schema/index.ts';
import { limiteDeSede } from '#lib/server/db/sede.ts';
import type { Ejecutor } from '#lib/server/estados.ts';

export type PuntoVenta = { numero: number; sede_id: number | null; sede: string | null };

export async function puntosDeVenta(
	ejecutor: Ejecutor,
	puntoDeLaEmpresa: number | null | undefined
): Promise<PuntoVenta[]> {
	const conSede = await ejecutor
		.select({ numero: sql<number>`${sedes.punto_venta}`, sede_id: sedes.id, sede: sedes.nombre })
		.from(sedes)
		.where(and(eq(sedes.activo, true), isNotNull(sedes.punto_venta)))
		.orderBy(asc(sql`lower(${sedes.nombre})`));
	if (conSede.length || (await limiteDeSede(ejecutor)) !== null) return conSede;
	return puntoDeLaEmpresa ? [{ numero: puntoDeLaEmpresa, sede_id: null, sede: null }] : [];
}

export function elegirPuntoVenta(puntos: PuntoVenta[], pedido?: number | null) {
	if (!puntos.length) error(400, 'Configurá el punto de venta de facturación electrónica');
	if (!pedido) {
		if (puntos.length > 1) error(400, 'Elegí la sede que factura');
		return puntos[0].numero;
	}
	if (!puntos.some(({ numero }) => numero === pedido)) {
		error(400, `El punto de venta ${pedido} no está habilitado para facturar`);
	}
	return pedido;
}

async function sedeDelCliente(ejecutor: Ejecutor, contactoId: number) {
	const filas = await ejecutor
		.selectDistinct({ sede_id: depositos.sede_id })
		.from(lugares)
		.innerJoin(depositos, eq(depositos.id, lugares.deposito_id))
		.where(
			and(
				eq(lugares.contacto_id, contactoId),
				eq(lugares.activo, true),
				isNotNull(depositos.sede_id)
			)
		)
		.limit(2);
	return filas.length === 1 ? filas[0].sede_id : null;
}

export async function sugerirPuntoVenta(
	ejecutor: Ejecutor,
	puntos: PuntoVenta[],
	origen: {
		factura_id?: number;
		contacto_id?: number;
		empleado_id?: number | null;
	}
) {
	if (puntos.length < 2) return puntos[0]?.numero ?? null;
	const deSede = (id: number | null | undefined) =>
		id ? puntos.find(({ sede_id }) => sede_id === id)?.numero : undefined;

	if (origen.factura_id) {
		const [factura] = await ejecutor
			.select({ punto_venta: facturas.punto_venta })
			.from(facturas)
			.where(eq(facturas.id, origen.factura_id));
		if (puntos.some(({ numero }) => numero === factura?.punto_venta)) return factura.punto_venta;
	}
	const delCliente =
		origen.contacto_id && deSede(await sedeDelCliente(ejecutor, origen.contacto_id));
	if (delCliente) return delCliente;
	if (!origen.empleado_id) return null;
	const [empleado] = await ejecutor
		.select({ sede_id: empleados.sede_id })
		.from(empleados)
		.where(eq(empleados.id, origen.empleado_id));
	return deSede(empleado?.sede_id) ?? null;
}

export async function domicilioDelPuntoVenta(ejecutor: Ejecutor, numero: number) {
	const [sede] = await ejecutor
		.select({ direccion: sedes.direccion })
		.from(sedes)
		.where(eq(sedes.punto_venta, numero));
	return sede?.direccion ?? null;
}
