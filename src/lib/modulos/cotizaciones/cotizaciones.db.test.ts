import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { crearInsumoDePrueba, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	conDb,
	crearEstado,
	crearPedidoDePrueba,
	crearProductoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import type { Tx } from '#lib/server/db/index.ts';
import {
	cotizaciones,
	lineas_cotizacion,
	logs_cambios_estado,
	logs_sistema,
	notas_cotizacion,
	pedidos,
	transiciones_estado
} from '#lib/server/db/schema/index.ts';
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

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function preparar(tx: Tx, empresa: EmpresaDePrueba) {
	const ingresada = await crearEstado(tx, 'ingresada', 'cotizacion');
	const asignada = await crearEstado(tx, 'asignada', 'cotizacion');
	const enviada = await crearEstado(tx, 'enviada', 'cotizacion');
	const rechazada = await crearEstado(tx, 'rechazada', 'cotizacion');
	await tx.insert(transiciones_estado).values(
		[
			[ingresada, asignada],
			[ingresada, enviada],
			[ingresada, rechazada]
		].map(([origen, destino]) => ({
			estado_origen_id: origen.id,
			estado_destino_id: destino.id
		}))
	);
	const alta = (
		datos: Partial<Parameters<typeof insertarCotizacion>[1]> = {},
		tipoCambio: number | null = null
	) =>
		insertarCotizacion(
			tx,
			{
				contacto_id: empresa.cliente.id,
				canal: 'whatsapp',
				tipo_trabajo: 'fabricacion',
				descripcion: 'Escape',
				...datos
			},
			{
				usuarioId: empresa.usuario.id,
				ingresadaId: ingresada.id,
				asignadaId: asignada.id,
				tipoCambio
			}
		);
	return { ingresada, asignada, enviada, rechazada, alta };
}

const buscar = async (tx: Tx, id: number) =>
	(await tx.select().from(cotizaciones).where(eq(cotizaciones.id, id)))[0];

const concepto = {
	descripcion: 'Trabajo',
	cantidad: 2,
	precio_unitario: 100,
	visible_cliente: true,
	insumos_asociados: [],
	costo_materiales: 40
};

const totales = { validez_dias: 10, descuento_global_porcentaje: 10, incluir_iva: true };

describe('alta y asignación', () => {
	it('numera, completa condiciones y registra la asignación', () =>
		conDb(async ({ tx, empresa }) => {
			const { asignada, ingresada, alta } = await preparar(tx, empresa);
			const primera = await alta();
			const segunda = await alta({ asignada_a: empresa.empleado.id }, 1500);

			expect(primera.numero).toBe('C-00001');
			expect(segunda.numero).toBe('C-00002');
			expect((await buscar(tx, primera.id)).estado_id).toBe(ingresada.id);
			expect(await buscar(tx, segunda.id)).toMatchObject({
				estado_id: asignada.id,
				tipo_cambio: 1500,
				creada_por: empresa.usuario.id,
				condiciones_pago: '50% de anticipo al aprobar, saldo contra entrega.'
			});
			expect(await tx.select().from(logs_cambios_estado)).toHaveLength(1);

			expect(
				await asignar(tx, primera.id, empresa.empleado.id, empresa.usuario.id, asignada.id)
			).toBe('C-00001');
			expect((await buscar(tx, primera.id)).estado_id).toBe(asignada.id);
			expect(await tx.select().from(logs_cambios_estado)).toHaveLength(2);
		}));

	it('rechaza clientes, empleados y cotizaciones de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { asignada, alta } = await preparar(tx, empresa);
			const propia = await alta();

			await expect(alta({ contacto_id: ajena.cliente.id })).rejects.toMatchObject({ status: 404 });
			await expect(alta({ contacto_distribuidor_id: ajena.cliente.id })).rejects.toMatchObject({
				status: 404
			});
			await expect(alta({ asignada_a: ajena.empleado.id })).rejects.toMatchObject({ status: 404 });
			await expect(
				asignar(tx, propia.id, ajena.empleado.id, empresa.usuario.id, asignada.id)
			).rejects.toMatchObject({ status: 404 });

			const extrana = await comoEmpresa(tx, ajena, empresa, async () => {
				const [fila] = await tx
					.insert(cotizaciones)
					.values({
						numero_cotizacion: 'C-9',
						contacto_id: ajena.cliente.id,
						descripcion: 'Ajena',
						estado_id: (await crearEstado(tx, 'ingresada', 'cotizacion')).id
					})
					.returning();
				return fila;
			});
			const usuario = empresa.usuario.id;
			for (const accion of [
				() => agregarNota(tx, extrana.id, usuario, 'Hola'),
				() => asignar(tx, extrana.id, empresa.empleado.id, usuario, asignada.id),
				() => cotizar(tx, extrana.id, [concepto], totales),
				() =>
					cambiarEstado(tx, { cotizacion_id: extrana.id, estado_destino_id: asignada.id }, usuario),
				() =>
					editarDatos(
						tx,
						{ id: extrana.id, canal: 'email', descripcion: 'x', observaciones: null },
						usuario
					),
				() => cambiarTipoTrabajo(tx, extrana.id, 'reparacion', usuario)
			]) {
				await expect(accion()).rejects.toMatchObject({ status: 404 });
			}
			await expect(borrarCotizacion(tx, extrana.id)).rejects.toMatchObject({ status: 409 });
			expect(await nombreCliente(tx, ajena.cliente.id)).toBeNull();
		}));
});

describe('cotizar', () => {
	it('reemplaza las líneas y calcula el total con descuento e IVA', () =>
		conDb(async ({ tx, empresa }) => {
			const { alta } = await preparar(tx, empresa);
			const { id } = await alta();
			await tx.insert(lineas_cotizacion).values({
				cotizacion_id: id,
				es_personalizado: true,
				es_flete_recepcion: true,
				descripcion: 'Flete',
				precio_unitario: 1
			});

			await cotizar(tx, id, [concepto, { ...concepto, descripcion: 'Flete' }], totales);

			expect(await buscar(tx, id)).toMatchObject({
				precio_total: 435.6,
				incluir_iva: true,
				validez_dias: 10
			});
			const lineas = await tx
				.select()
				.from(lineas_cotizacion)
				.orderBy(lineas_cotizacion.orden_linea);
			expect(lineas.map((linea) => linea.es_flete_recepcion)).toEqual([false, true]);
		}));

	it('rechaza un neto menor al costo y productos o insumos de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { alta } = await preparar(tx, empresa);
			const { id } = await alta();
			const insumo = await comoEmpresa(tx, ajena, empresa, () => crearInsumoDePrueba(tx));
			const producto = await comoEmpresa(tx, ajena, empresa, () => crearProductoDePrueba(tx));

			await expect(
				cotizar(tx, id, [concepto], { ...totales, precio_total: 50 })
			).rejects.toMatchObject({ status: 400 });
			await expect(
				cotizar(tx, id, [{ ...concepto, insumo_id: insumo.id }], totales)
			).rejects.toMatchObject({ status: expect.any(Number) });
			await expect(
				cotizar(tx, id, [{ ...concepto, producto_id: producto.id }], totales)
			).rejects.toMatchObject({ status: expect.any(Number) });
			expect(await tx.select().from(lineas_cotizacion)).toHaveLength(0);
		}));
});

describe('estado, datos y baja', () => {
	it('cambia el estado, exige motivo al rechazar y guarda la fecha de envío', () =>
		conDb(async ({ tx, empresa }) => {
			const { enviada, rechazada, alta } = await preparar(tx, empresa);
			const { id } = await alta();
			const usuario = empresa.usuario.id;

			await expect(
				cambiarEstado(tx, { cotizacion_id: id, estado_destino_id: rechazada.id }, usuario)
			).rejects.toMatchObject({ status: 400 });
			const { destino } = await cambiarEstado(
				tx,
				{ cotizacion_id: id, estado_destino_id: enviada.id },
				usuario
			);

			expect(destino.slug).toBe('enviada');
			expect((await buscar(tx, id)).fecha_envio).toBeInstanceOf(Date);
			await expect(
				cambiarEstado(tx, { cotizacion_id: id, estado_destino_id: rechazada.id }, usuario)
			).rejects.toMatchObject({ status: 409 });
		}));

	it('audita solo los cambios reales y copia el tipo de trabajo al pedido', () =>
		conDb(async ({ tx, empresa }) => {
			const { alta } = await preparar(tx, empresa);
			const { id } = await alta();
			const usuario = empresa.usuario.id;
			const iguales = { id, canal: 'whatsapp', descripcion: 'Escape', observaciones: null };

			await editarDatos(tx, iguales, usuario);
			await cambiarTipoTrabajo(tx, id, 'fabricacion', usuario);
			expect(await tx.select().from(logs_sistema)).toHaveLength(0);

			const pendiente = await crearEstado(tx, 'pendiente');
			const pedido = await crearPedidoDePrueba(tx, {
				contacto_id: empresa.cliente.id,
				estado_id: pendiente.id
			});
			await tx.update(cotizaciones).set({ pedido_id: pedido.id }).where(eq(cotizaciones.id, id));
			await editarDatos(tx, { ...iguales, observaciones: 'Urgente' }, usuario);
			await cambiarTipoTrabajo(tx, id, 'reparacion', usuario);

			const [actualizado] = await tx.select().from(pedidos).where(eq(pedidos.id, pedido.id));
			expect(actualizado.tipo_trabajo).toBe('reparacion');
			expect(await tx.select().from(logs_sistema)).toHaveLength(2);
			await expect(borrarCotizacion(tx, id)).rejects.toMatchObject({ status: 409 });
			await expect(cotizar(tx, id, [concepto], totales)).rejects.toMatchObject({ status: 409 });
		}));

	it('agrega notas y borra una cotización sin pedido', () =>
		conDb(async ({ tx, empresa }) => {
			const { alta } = await preparar(tx, empresa);
			const { id } = await alta();

			await agregarNota(tx, id, empresa.usuario.id, 'Hola');
			expect(await tx.select().from(notas_cotizacion)).toHaveLength(1);
			await borrarCotizacion(tx, id);

			expect(await buscar(tx, id)).toBeUndefined();
		}));
});
