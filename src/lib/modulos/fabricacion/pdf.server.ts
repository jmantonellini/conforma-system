import { and, eq, inArray, or } from 'drizzle-orm';
import logoUrl from '#lib/assets/Logo.png';
import { db } from '#lib/server/db/index.ts';
import { adjuntos } from '#lib/server/db/schema/index.ts';
import { formatearAtributo } from '#lib/modulos/productos/atributos.ts';
import { obtenerEmpresa } from '#lib/server/empresa.ts';
import { leerObjeto } from '#lib/server/almacenamiento.ts';
import { imagenEnCache, logoEmpresa } from '#lib/server/pdf/imagenes.ts';
import type { MaterialSnapshot } from '#lib/modulos/ventas/tipos.ts';
import { getOrdenFabricacion } from './fabricacion-consultas.remote';
import { ETIQUETA_PRIORIDAD, PRIORIDAD_FABRICACION, rangosNumeros } from './tipos';
import { renderizarOrden } from './pdf/render';

async function planosDe(ordenId: number, productoIds: number[]) {
	const condiciones = [
		and(eq(adjuntos.orden_fabricacion_id, ordenId), eq(adjuntos.categoria, 'plano'))
	];
	if (productoIds.length) {
		condiciones.push(
			and(inArray(adjuntos.producto_id, productoIds), eq(adjuntos.categoria, 'plano'))
		);
	}
	const filas = await db
		.select({ id: adjuntos.id, key: adjuntos.archivo_key, nombre: adjuntos.nombre_original })
		.from(adjuntos)
		.where(or(...condiciones))
		.orderBy(adjuntos.id);
	return Promise.all(
		filas.map(async (plano) => ({
			nombre: plano.nombre,
			imagen: await imagenEnCache(plano.key, () => leerObjeto(plano.key), { vertical: true }).catch(
				(error) => {
					console.error(`[pdf] Plano ${plano.id} (${plano.nombre}) no se pudo preparar`, error);
					return null;
				}
			)
		}))
	);
}

export async function generarPDFFabricacion(ordenId: number) {
	const orden = await getOrdenFabricacion(ordenId);
	const [planos, empresa] = await Promise.all([
		planosDe(
			ordenId,
			orden.trabajos.flatMap((trabajo) => (trabajo.producto_id ? [trabajo.producto_id] : []))
		),
		obtenerEmpresa()
	]);
	const logo = await logoEmpresa(empresa?.logo_url, logoUrl).catch(() => null);

	const material = (m: MaterialSnapshot, adicional: boolean) => ({
		codigo: m.codigo ?? null,
		nombre: m.nombre,
		cantidad: m.cantidad,
		unidad: m.unidad ?? 'unidad',
		adicional
	});
	const varios = orden.trabajos.length > 1;
	const nombreTrabajo = (trabajo: (typeof orden.trabajos)[number]) =>
		trabajo.producto
			? [trabajo.producto.codigo, trabajo.producto.nombre].filter(Boolean).join(' · ')
			: trabajo.descripcion;
	const prioridad = orden.prioridad ?? PRIORIDAD_FABRICACION.NORMAL;

	return renderizarOrden({
		id: orden.id,
		trabajo: orden.nombre_trabajo,
		pedido: orden.pedido_numero ?? null,
		cliente: orden.cliente_nombre ?? null,
		esParaStock: orden.es_para_stock,
		emision: orden.created_at ?? new Date(),
		entregaEstimada: orden.fecha_fin_estimada,
		cantidad: orden.cantidad_total,
		numeros: rangosNumeros(orden.unidades.map((unidad) => unidad.numero)),
		terminadas: orden.cantidad_producida,
		prioridad: {
			nombre: ETIQUETA_PRIORIDAD[prioridad]?.nombre ?? 'Normal',
			urgente: prioridad > PRIORIDAD_FABRICACION.NORMAL
		},
		responsable: orden.empleado
			? [orden.empleado.nombre, orden.empleado.apellido].filter(Boolean).join(' ')
			: null,
		trabajos: orden.trabajos.map((trabajo) => ({
			producto: nombreTrabajo(trabajo),
			cantidad: trabajo.cantidad,
			medidas: trabajo.atributos.map((grupo) => ({
				nombre: grupo.nombre,
				valores: grupo.atributos.map((a) => ({
					etiqueta: a.etiqueta,
					valor: formatearAtributo({ valor: a.valor, unidad: null }),
					unidad: a.unidad
				}))
			})),
			materiales: (trabajo.insumos_requeridos as MaterialSnapshot[]).map((m) => material(m, false))
		})),
		adicionales: (orden.insumos_adicionales as MaterialSnapshot[]).map((m) => material(m, true)),
		notas: [
			orden.observaciones,
			...[
				...new Map(
					orden.trabajos.flatMap((trabajo) =>
						trabajo.producto?.notas_fabricacion?.trim()
							? [
									[
										trabajo.producto.id,
										varios
											? `${trabajo.producto.nombre}: ${trabajo.producto.notas_fabricacion}`
											: trabajo.producto.notas_fabricacion
									] as const
								]
							: []
					)
				).values()
			]
		].filter((nota): nota is string => !!nota?.trim()),
		empresa: { razonSocial: empresa?.razon_social || 'Conforma', logo },
		planos,
		impreso: new Date()
	});
}
