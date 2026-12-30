import { describe, expect, it, vi } from 'vitest';
import {
	cobrarFactura,
	comoEmpresa,
	conDb,
	crearClienteDePrueba,
	crearEstado,
	crearFacturaDePrueba,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import {
	cheques,
	contactos,
	cuentas_fondos,
	logs_sistema,
	movimientos_fondos,
	pagos,
	recibo_imputaciones,
	recibo_medios,
	recibos
} from '#lib/server/db/schema/index.ts';
import type { Tx } from '#lib/server/db/index.ts';
import type { EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import { dolarBNA } from '#lib/modulos/ventas/moneda.server.ts';
import type { DatosRecibo } from './cobranzas.schema';
import {
	anularReciboTx,
	bloquearFacturas,
	bloquearPedidos,
	clienteExiste,
	crearReciboTx,
	darDeBajaSaldoTx,
	imputarReciboTx,
	facturasConSaldo,
	pedidosConSaldo,
	pendientesDeClientes,
	clientesParaElegir
} from './cobranzas.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

vi.mock('#lib/modulos/ventas/moneda.server.ts', () => ({ dolarBNA: vi.fn() }));

const saldos = async (contactoId: number) =>
	(await facturasConSaldo(contactoId)).map((f) => [f.id, f.saldo, f.credito]);

describe('saldo de facturas', () => {
	it('descuenta cobros no anulados, cobrado previo y notas de crédito asociadas', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const factura = await crearFacturaDePrueba(tx, id, { cobrado_previo: 100 });
			await crearFacturaDePrueba(tx, id, {
				tipo: 'NCA',
				total: 200,
				factura_asociada_id: factura.id
			});
			await crearFacturaDePrueba(tx, id, { estado: 'pendiente' });
			await cobrarFactura(tx, id, factura.id, 300);
			await cobrarFactura(tx, id, factura.id, 50, true);
			expect(await saldos(id)).toEqual([[factura.id, 400, false]]);
			await cobrarFactura(tx, id, factura.id, 400);
			expect(await saldos(id)).toEqual([]);
		}));

	it('una nota de crédito suelta queda a favor del cliente', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const nota = await crearFacturaDePrueba(tx, id, { tipo: 'NCA', total: 200 });
			await cobrarFactura(tx, id, nota.id, 50);
			expect(await saldos(id)).toEqual([[nota.id, 150, true]]);
		}));

	it('bloquea solo facturas propias, del cliente, autorizadas y sin pedido', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const pedido = await crearPedidoDePrueba(tx, { contacto_id: id, estado_id: estado.id });
			const otroCliente = await crearClienteDePrueba(tx);
			const factura = await crearFacturaDePrueba(tx, id);
			const invalidas = [
				await crearFacturaDePrueba(tx, otroCliente.id),
				await crearFacturaDePrueba(tx, id, { pedido_id: pedido.id }),
				await crearFacturaDePrueba(tx, id, { estado: 'pendiente' })
			];
			const otra = await comoEmpresa(tx, ajena, empresa, () =>
				crearFacturaDePrueba(tx, ajena.cliente.id)
			);
			expect((await bloquearFacturas(tx, id, [factura.id])).get(factura.id)?.saldo).toBe(1000);
			for (const invalida of invalidas) {
				await expect(bloquearFacturas(tx, id, [invalida.id])).rejects.toMatchObject({
					status: 400
				});
			}
			await expect(bloquearFacturas(tx, id, [otra.id])).rejects.toMatchObject({ status: 404 });
		}));
});

describe('saldo de pedidos', () => {
	it('descuenta anticipo y pagos, y omite históricos y cancelados', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const cancelado = await crearEstado(tx, 'cancelado');
			const base = { contacto_id: id, estado_id: estado.id };
			const pedido = await crearPedidoDePrueba(tx, { ...base, anticipo: 100 });
			await tx.insert(pagos).values({ pedido_id: pedido.id, monto: 250, monto_aplicado: 250 });
			await crearPedidoDePrueba(tx, { ...base, historico: true });
			await crearPedidoDePrueba(tx, { ...base, estado_id: cancelado.id });
			await crearPedidoDePrueba(tx, { ...base, anticipo: 1000 });

			expect((await pedidosConSaldo(id)).map((p) => [p.id, p.pagado, p.saldo])).toEqual([
				[pedido.id, 350, 650]
			]);
			expect((await bloquearPedidos(tx, id, [pedido.id])).get(pedido.id)?.saldo).toBe(650);
		}));

	it('junta pedidos y facturas pendientes sin lo de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const entregado = await crearEstado(tx, 'entregado');
			const viejo = new Date(Date.now() - 40 * 86_400_000);
			await crearPedidoDePrueba(tx, { contacto_id: id, estado_id: estado.id });
			await crearPedidoDePrueba(tx, {
				contacto_id: id,
				estado_id: entregado.id,
				fecha_pedido: viejo
			});
			await crearFacturaDePrueba(tx, id);
			await crearFacturaDePrueba(tx, id, { tipo: 'NCA', total: 10 });
			await comoEmpresa(tx, ajena, empresa, () => crearFacturaDePrueba(tx, ajena.cliente.id));

			expect(await pendientesDeClientes()).toHaveLength(4);
			expect(await pendientesDeClientes({ entrega: 'sin_entregar' })).toHaveLength(1);
			expect(await pendientesDeClientes({ entrega: 'entregado' })).toHaveLength(2);
			expect(await pendientesDeClientes({ antiguedad: '30' })).toHaveLength(1);
		}));

	it('rechaza pedidos de otro cliente, cancelados o ajenos, y clientes ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const cancelado = await crearEstado(tx, 'cancelado');
			const otroCliente = await crearClienteDePrueba(tx);
			const invalidos = [
				await crearPedidoDePrueba(tx, { contacto_id: otroCliente.id, estado_id: estado.id }),
				await crearPedidoDePrueba(tx, { contacto_id: id, estado_id: cancelado.id })
			];
			const otro = await comoEmpresa(tx, ajena, empresa, async () => {
				const ajeno = await crearEstado(tx, 'ingresado');
				return crearPedidoDePrueba(tx, { contacto_id: ajena.cliente.id, estado_id: ajeno.id });
			});
			for (const pedido of invalidos) {
				await expect(bloquearPedidos(tx, id, [pedido.id])).rejects.toMatchObject({ status: 400 });
			}
			await expect(bloquearPedidos(tx, id, [otro.id])).rejects.toMatchObject({ status: 404 });
			await expect(clienteExiste(tx, ajena.cliente.id)).rejects.toMatchObject({ status: 404 });
		}));

	it('no deja cobrar un pedido histórico', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const estado = await crearEstado(tx, 'ingresado');
			const pedido = await crearPedidoDePrueba(tx, {
				contacto_id: id,
				estado_id: estado.id,
				historico: true
			});
			await expect(bloquearPedidos(tx, id, [pedido.id])).rejects.toMatchObject({ status: 400 });
		}));
});

async function preparar(tx: Tx, empresa: EmpresaDePrueba) {
	const estado = await crearEstado(tx, 'ingresado');
	const [caja, banco] = await tx
		.insert(cuentas_fondos)
		.values([
			{ nombre: 'Caja', tipo: 'caja', moneda: 'ARS' },
			{ nombre: 'Banco', tipo: 'banco', moneda: 'ARS' }
		])
		.returning();
	const base = { contacto_id: empresa.cliente.id, estado_id: estado.id, moneda: 'ARS' as const };
	const pedido = await crearPedidoDePrueba(tx, base);
	const efectivo = (importe: number, cuenta_id = caja.id) =>
		({ tipo: 'efectivo', importe, cuenta_id, detalle: '' }) as const;
	const datos = (valores: Partial<DatosRecibo> = {}): DatosRecibo => ({
		contacto_id: empresa.cliente.id,
		fecha: '2026-03-10',
		moneda: 'ARS',
		comprobante_externo: '',
		observaciones: '',
		medios: [efectivo(600)],
		imputaciones: [],
		facturas: [],
		...valores
	});
	const crear = (valores?: Partial<DatosRecibo>) =>
		tx.transaction((t) => crearReciboTx(t, datos(valores), empresa.usuario.id));
	const imputar = (
		recibo_id: number,
		imputaciones: DatosRecibo['imputaciones'],
		facturas: DatosRecibo['facturas'] = []
	) =>
		tx.transaction((t) =>
			imputarReciboTx(t, { recibo_id, imputaciones, facturas }, empresa.usuario.id)
		);
	const anular = (recibo_id: number) =>
		tx.transaction((t) =>
			anularReciboTx(t, { recibo_id, motivo: 'Error de carga' }, empresa.usuario.id)
		);
	return { base, caja, banco, pedido, efectivo, crear, imputar, anular };
}

const saldoDe = async (contactoId: number, pedidoId: number) =>
	(await pedidosConSaldo(contactoId)).find((p) => p.id === pedidoId)?.saldo ?? 0;

const acciones = async (tx: Tx) =>
	(await tx.select().from(logs_sistema).orderBy(logs_sistema.id)).map((l) => l.accion);

const cheque = {
	tipo: 'cheque',
	importe: 500,
	cheque: {
		electronico: false,
		banco: 'Nación',
		numero: '123',
		librador: '',
		cuit_librador: '',
		fecha_pago: '2026-04-10'
	}
} as const;

describe('crear e imputar recibos', () => {
	it('imputa en partes, numera, mueve tesorería y audita', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const { pedido, caja, crear, imputar } = await preparar(tx, empresa);
			const primero = await crear({ imputaciones: [{ pedido_id: pedido.id, importe: 400 }] });
			expect(primero.cuentas).toEqual([caja.id]);
			expect(await saldoDe(id, pedido.id)).toBe(600);
			expect((await tx.select().from(movimientos_fondos)).map((m) => m.importe)).toEqual([600]);

			await expect(
				imputar(primero.id, [{ pedido_id: pedido.id, importe: 201 }])
			).rejects.toMatchObject({
				status: 400,
				body: { message: expect.stringContaining('sin imputar') }
			});
			await imputar(primero.id, [{ pedido_id: pedido.id, importe: 200 }]);
			expect(await saldoDe(id, pedido.id)).toBe(400);
			expect((await tx.select().from(pagos)).map((p) => [p.monto_aplicado, p.metodo_pago])).toEqual(
				[
					[400, 'efectivo'],
					[200, 'efectivo']
				]
			);
			expect(await acciones(tx)).toEqual(['pago', 'pago']);

			await crear();
			expect((await tx.select().from(recibos).orderBy(recibos.id)).map((r) => r.numero)).toEqual([
				1, 2
			]);
		}));

	it('rechaza importes de más y repetidos sin dejar nada', () =>
		conDb(async ({ tx, empresa }) => {
			const { pedido, crear } = await preparar(tx, empresa);
			const imputacion = { pedido_id: pedido.id, importe: 100 };
			const factura = await crearFacturaDePrueba(tx, empresa.cliente.id);
			const enFactura = { factura_id: factura.id, importe: 100 };
			const casos: [Partial<DatosRecibo>, string][] = [
				[{ imputaciones: [{ pedido_id: pedido.id, importe: 601 }] }, 'supera el total'],
				[{ imputaciones: [imputacion, imputacion] }, 'pedido imputado dos veces'],
				[{ facturas: [enFactura, enFactura] }, 'factura imputada dos veces'],
				[
					{
						medios: [cheque, { ...cheque, importe: 1000 }],
						imputaciones: [{ pedido_id: pedido.id, importe: 1100 }]
					},
					'y el saldo es'
				]
			];
			for (const [valores, mensaje] of casos) {
				await expect(crear(valores)).rejects.toMatchObject({
					status: 400,
					body: { message: expect.stringContaining(mensaje) }
				});
			}
			expect(await tx.select().from(recibos)).toEqual([]);
			expect(await tx.select().from(cheques)).toEqual([]);
		}));

	it('cobra facturas en partes y solo en pesos', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const { crear, imputar } = await preparar(tx, empresa);
			const factura = await crearFacturaDePrueba(tx, id);
			const recibo = await crear({ facturas: [{ factura_id: factura.id, importe: 250 }] });
			expect(await saldos(id)).toEqual([[factura.id, 750, false]]);
			await imputar(recibo.id, [], [{ factura_id: factura.id, importe: 350 }]);
			expect(await saldos(id)).toEqual([[factura.id, 400, false]]);
			await expect(
				crear({
					medios: [cheque],
					moneda: 'USD',
					facturas: [{ factura_id: factura.id, importe: 10 }]
				})
			).rejects.toMatchObject({ status: 400 });
		}));

	it('convierte entre monedas con el cambio indicado o el del BNA', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const { base, efectivo, crear, imputar } = await preparar(tx, empresa);
			const enDolares = await crearPedidoDePrueba(tx, {
				...base,
				moneda: 'USD',
				precio_total: 100
			});
			const medios = [efectivo(50_000)];
			await crear({
				medios,
				tipo_cambio: 1000,
				imputaciones: [{ pedido_id: enDolares.id, importe: 20_000 }]
			});
			expect(await saldoDe(id, enDolares.id)).toBe(80);

			const aCuenta = await crear({ medios });
			vi.mocked(dolarBNA).mockResolvedValueOnce(null);
			await expect(
				imputar(aCuenta.id, [{ pedido_id: enDolares.id, importe: 25_000 }])
			).rejects.toMatchObject({ status: 400 });
			vi.mocked(dolarBNA).mockResolvedValueOnce({ venta: 1250 } as Awaited<
				ReturnType<typeof dolarBNA>
			>);
			await imputar(aCuenta.id, [{ pedido_id: enDolares.id, importe: 25_000 }]);
			expect(await saldoDe(id, enDolares.id)).toBe(60);
			expect(
				(await tx.select().from(recibos).orderBy(recibos.id)).map((r) => r.tipo_cambio)
			).toEqual([1000, 1250]);
		}));

	it('no usa pedidos, clientes, cuentas ni recibos de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const { pedido, efectivo, crear, imputar, anular } = await preparar(tx, empresa);
			const otra = await comoEmpresa(tx, ajena, empresa, async () => {
				const datos = await preparar(tx, ajena);
				return { ...datos, recibo: await datos.crear() };
			});
			const imputacion = [{ pedido_id: otra.pedido.id, importe: 100 }];
			await expect(crear({ imputaciones: imputacion })).rejects.toMatchObject({ status: 404 });
			await expect(crear({ contacto_id: ajena.cliente.id })).rejects.toMatchObject({
				status: 404
			});
			await expect(crear({ medios: [efectivo(10, otra.caja.id)] })).rejects.toMatchObject({
				status: 400
			});
			const propio = await crear();
			await expect(imputar(propio.id, imputacion)).rejects.toMatchObject({ status: 404 });
			await expect(
				imputar(otra.recibo.id, [{ pedido_id: pedido.id, importe: 1 }])
			).rejects.toMatchObject({ status: 404 });
			await expect(anular(otra.recibo.id)).rejects.toMatchObject({ status: 404 });
		}));
});

describe('anular recibos', () => {
	it('revierte pagos, facturas, tesorería y cheques, y lo audita', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const { pedido, efectivo, crear, imputar, anular } = await preparar(tx, empresa);
			const factura = await crearFacturaDePrueba(tx, id);
			const recibo = await crear({
				medios: [efectivo(300), cheque],
				imputaciones: [{ pedido_id: pedido.id, importe: 500 }],
				facturas: [{ factura_id: factura.id, importe: 300 }]
			});
			expect((await tx.select().from(cheques))[0]).toMatchObject({
				estado: 'en_cartera',
				librador: 'Banco',
				importe: 500,
				recibo_id: recibo.id
			});
			expect((await tx.select().from(pagos))[0].metodo_pago).toBe('varios');

			await anular(recibo.id);
			expect(await saldoDe(id, pedido.id)).toBe(1000);
			expect(await saldos(id)).toEqual([[factura.id, 1000, false]]);
			expect(await tx.select().from(movimientos_fondos)).toEqual([]);
			expect(await tx.select().from(recibo_imputaciones)).toEqual([]);
			expect((await tx.select().from(cheques))[0].estado).toBe('anulado');
			expect((await tx.select().from(recibos))[0]).toMatchObject({
				anulado: true,
				motivo_anulacion: 'Error de carga'
			});
			expect(await acciones(tx)).toEqual(['pago', 'pago_eliminado']);
			await expect(anular(recibo.id)).rejects.toMatchObject({ status: 400 });
			await expect(
				imputar(recibo.id, [{ pedido_id: pedido.id, importe: 1 }])
			).rejects.toMatchObject({ status: 400 });
		}));

	it('no anula con el cheque fuera de cartera ni con la transferencia conciliada', () =>
		conDb(async ({ tx, empresa }) => {
			const { banco, crear, anular } = await preparar(tx, empresa);
			const conCheque = await crear({ medios: [cheque] });
			await tx.update(cheques).set({ estado: 'depositado' });
			await expect(anular(conCheque.id)).rejects.toMatchObject({
				status: 400,
				body: { message: expect.stringContaining('ya no está en cartera') }
			});
			const transferencia = await crear({
				medios: [{ tipo: 'transferencia', importe: 100, cuenta_id: banco.id, detalle: '' }]
			});
			await tx.update(movimientos_fondos).set({ conciliado: true });
			await expect(anular(transferencia.id)).rejects.toMatchObject({
				status: 400,
				body: { message: expect.stringContaining('conciliada') }
			});
		}));
});

describe('dar de baja saldos', () => {
	it('genera un recibo de ajuste por moneda que deja todo saldado', () =>
		conDb(async ({ tx, empresa }) => {
			const id = empresa.cliente.id;
			const { base, pedido } = await preparar(tx, empresa);
			const enDolares = await crearPedidoDePrueba(tx, {
				...base,
				moneda: 'USD',
				precio_total: 100
			});
			const factura = await crearFacturaDePrueba(tx, id);
			await darDeBajaSaldoTx(
				tx,
				{
					contacto_id: id,
					motivo: 'Incobrable',
					pedidos: [pedido.id, enDolares.id, pedido.id],
					facturas: [factura.id]
				},
				empresa.usuario.id
			);
			expect(await pedidosConSaldo(id)).toEqual([]);
			expect(await saldos(id)).toEqual([]);
			expect(
				(await tx.select().from(recibos).orderBy(recibos.id)).map((r) => [
					r.moneda,
					r.total,
					r.ajuste
				])
			).toEqual([
				['USD', 100, true],
				['ARS', 2000, true]
			]);
			expect((await tx.select().from(recibo_medios)).map((m) => m.tipo)).toEqual([
				'ajuste',
				'ajuste'
			]);
			expect(await tx.select().from(movimientos_fondos)).toEqual([]);
		}));
});

describe('clientesParaElegir', () => {
	it('lista los clientes aunque ninguno tenga deuda, y pone primero a los que deben', () =>
		conDb(async ({ tx, empresa: { cliente } }) => {
			const [otro] = await tx
				.insert(contactos)
				.values({ razon_social: 'Zeta', es_cliente: true })
				.returning();
			const elegir = async (filtros = {}) =>
				(await clientesParaElegir(filtros)).map((c) => [c.id, c.con_saldo]);
			expect(await elegir()).toEqual([
				[cliente.id, false],
				[otro.id, false]
			]);
			await crearFacturaDePrueba(tx, otro.id, { total: 100 });
			expect(await elegir()).toEqual([
				[otro.id, true],
				[cliente.id, false]
			]);
			expect(await elegir({ incluir: cliente.id })).toEqual([
				[cliente.id, false],
				[otro.id, true]
			]);
			expect(await elegir({ busqueda: 'zet' })).toEqual([[otro.id, true]]);
		}));
});
