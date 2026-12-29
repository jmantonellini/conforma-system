import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { conBaseDePrueba, crearProveedorDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa } from '#lib/server/db/prueba-datos.ts';
import {
	cheques,
	comprobantes_compra,
	cuentas_fondos,
	movimientos_fondos,
	orden_pago_medios,
	ordenes_pago,
	regimenes_retencion
} from '#lib/server/db/schema/index.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import {
	anularOrdenPagoTx,
	corregirChequePropioTx,
	crearOrdenPagoTx,
	datosRetencion,
	reponerChequeTx
} from './pagos.server';
import type { DatosOrdenPago } from './pagos.schema';
import { conciliarMovimientoTx } from './tesoreria.server';

const hoy = fechaInput(new Date());

async function crearCuenta(tx: Tx, valores: Partial<typeof cuentas_fondos.$inferInsert> = {}) {
	const [cuenta] = await tx
		.insert(cuentas_fondos)
		.values({ nombre: `Banco ${Math.random()}`, tipo: 'banco', ...valores })
		.returning();
	return cuenta;
}

let numero = 0;
async function crearComprobante(
	tx: Tx,
	proveedor_id: number,
	valores: Partial<typeof comprobantes_compra.$inferInsert> = {}
) {
	const [comprobante] = await tx
		.insert(comprobantes_compra)
		.values({
			proveedor_id,
			tipo: 'FA',
			punto_venta: 1,
			numero: ++numero,
			fecha: new Date(),
			total: 1000,
			...valores
		})
		.returning();
	return comprobante;
}

async function crearChequeTercero(tx: Tx, valores: Partial<typeof cheques.$inferInsert> = {}) {
	const [cheque] = await tx
		.insert(cheques)
		.values({ banco: 'Nación', numero: '77', fecha_pago: new Date(), importe: 300, ...valores })
		.returning();
	return cheque;
}

const orden = (proveedor_id: number, valores: Partial<DatosOrdenPago> = {}): DatosOrdenPago => ({
	proveedor_id,
	fecha: hoy,
	moneda: 'ARS',
	imputaciones: [],
	medios: [],
	retener: true,
	observaciones: '',
	...valores
});

const efectivo = (cuenta_id: number, importe: number) =>
	({ tipo: 'efectivo', cuenta_id, importe, detalle: '' }) as const;

const propio = (cuenta_id: number, importe: number, numero = '100') =>
	({
		tipo: 'cheque_propio',
		cuenta_id,
		importe,
		numero,
		fecha_pago: hoy,
		electronico: false
	}) as const;

const movimientosDe = async (tx: Tx, ordenId: number) =>
	(
		await tx
			.select()
			.from(movimientos_fondos)
			.where(eq(movimientos_fondos.orden_pago_id, ordenId))
			.orderBy(movimientos_fondos.id)
	).map((m) => [m.cuenta_id, m.importe, m.conciliado]);

const chequesDe = async (tx: Tx) =>
	(await tx.select().from(cheques).orderBy(cheques.id)).map((c) => [c.numero, c.estado]);

describe('crearOrdenPagoTx', () => {
	it('paga varios comprobantes con efectivo, cheque propio y de tercero', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const proveedor = await crearProveedorDePrueba(tx);
			const caja = await crearCuenta(tx, { tipo: 'caja' });
			const banco = await crearCuenta(tx);
			const uno = await crearComprobante(tx, proveedor.id);
			const dos = await crearComprobante(tx, proveedor.id, { total: 500 });
			const tercero = await crearChequeTercero(tx);
			const creada = await crearOrdenPagoTx(
				tx,
				orden(proveedor.id, {
					imputaciones: [
						{ comprobante_id: uno.id, importe: 1000 },
						{ comprobante_id: dos.id, importe: 500 }
					],
					medios: [
						efectivo(caja.id, 400),
						propio(banco.id, 800),
						{ tipo: 'cheque_tercero', cheque_id: tercero.id }
					]
				}),
				empresa.usuario
			);
			const [fila] = await tx.select().from(ordenes_pago);
			expect([fila.id, fila.numero, fila.total]).toEqual([creada.id, 1, 1500]);
			expect(creada.cuentas).toEqual([caja.id, banco.id]);
			expect(await movimientosDe(tx, creada.id)).toEqual([
				[caja.id, -400, true],
				[banco.id, -800, false]
			]);
			expect(await chequesDe(tx)).toEqual([
				['77', 'endosado'],
				['100', 'emitido']
			]);
			await expect(
				crearOrdenPagoTx(
					tx,
					orden(proveedor.id, {
						imputaciones: [{ comprobante_id: uno.id, importe: 1 }],
						medios: [efectivo(caja.id, 1)]
					}),
					empresa.usuario
				)
			).rejects.toMatchObject({ status: 400 });
		}));

	it('registra un anticipo sin comprobantes y numera en orden', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const proveedor = await crearProveedorDePrueba(tx);
			const caja = await crearCuenta(tx, { tipo: 'caja' });
			const datos = orden(proveedor.id, { medios: [efectivo(caja.id, 250)] });
			await crearOrdenPagoTx(tx, datos, empresa.usuario);
			await crearOrdenPagoTx(tx, datos, empresa.usuario);
			const filas = await tx.select().from(ordenes_pago).orderBy(ordenes_pago.numero);
			expect(filas.map((f) => [f.numero, f.total, f.base_ganancias])).toEqual([
				[1, 250, 0],
				[2, 250, 0]
			]);
		}));

	it('retiene Ganancias y numera el certificado', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			await tx
				.insert(regimenes_retencion)
				.values({ codigo: '78', descripcion: 'Bienes', alicuota_inscripto: 2 });
			const proveedor = await crearProveedorDePrueba(tx);
			const caja = await crearCuenta(tx, { tipo: 'caja' });
			const factura = await crearComprobante(tx, proveedor.id, {
				total: 1210,
				neto_gravado: 1000,
				regimen_ganancias: '78'
			});
			const imputaciones = [{ comprobante_id: factura.id, importe: 1210 }];
			const previa = await datosRetencion(tx, proveedor.id, new Date(), imputaciones);
			expect([previa.base, previa.importe]).toEqual([1000, 20]);
			await crearOrdenPagoTx(
				tx,
				orden(proveedor.id, { imputaciones, medios: [efectivo(caja.id, 1190)] }),
				empresa.usuario
			);
			const medios = await tx.select().from(orden_pago_medios).orderBy(orden_pago_medios.id);
			expect(medios.map((m) => [m.tipo, m.importe, m.certificado])).toEqual([
				['efectivo', 1190, null],
				['retencion', 20, 1]
			]);
		}));

	it('rechaza datos inválidos', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const proveedor = await crearProveedorDePrueba(tx);
			const otro = await crearProveedorDePrueba(tx);
			const caja = await crearCuenta(tx, { tipo: 'caja' });
			const factura = await crearComprobante(tx, proveedor.id);
			const anulada = await crearComprobante(tx, proveedor.id, { anulado: true });
			const ajenaAlProveedor = await crearComprobante(tx, otro.id);
			const imputa = (comprobante_id: number, importe = 100) => ({ comprobante_id, importe });
			const casos: [Partial<DatosOrdenPago>, string][] = [
				[{ imputaciones: [imputa(factura.id), imputa(factura.id)] }, 'dos veces'],
				[{ imputaciones: [imputa(anulada.id)] }, 'anulado'],
				[{ imputaciones: [imputa(ajenaAlProveedor.id)] }, 'no es de este proveedor'],
				[{ imputaciones: [imputa(factura.id, 2000)] }, 'el saldo es'],
				[{ moneda: 'USD', imputaciones: [imputa(factura.id)] }, 'misma moneda'],
				[{ medios: [] }, 'Agregá cómo se paga'],
				[{ imputaciones: [imputa(factura.id, 500)] }, 'Faltan'],
				[{ medios: [propio(caja.id, 100)] }, 'no es una cuenta de banco']
			];
			for (const [valores, mensaje] of casos) {
				await expect(
					crearOrdenPagoTx(
						tx,
						orden(proveedor.id, { medios: [efectivo(caja.id, 100)], ...valores }),
						empresa.usuario
					)
				).rejects.toMatchObject({
					status: 400,
					body: { message: expect.stringContaining(mensaje) }
				});
			}
		}));

	it('no usa proveedores, comprobantes, cuentas ni cheques de otra empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const proveedor = await crearProveedorDePrueba(tx);
			const caja = await crearCuenta(tx, { tipo: 'caja' });
			const otra = await comoEmpresa(tx, ajena, empresa, async () => {
				const suyo = await crearProveedorDePrueba(tx);
				return {
					proveedor: suyo,
					factura: await crearComprobante(tx, suyo.id),
					caja: await crearCuenta(tx, { tipo: 'caja' }),
					cheque: await crearChequeTercero(tx)
				};
			});
			const crear = (datos: DatosOrdenPago) => crearOrdenPagoTx(tx, datos, empresa.usuario);
			await expect(
				crear(orden(otra.proveedor.id, { medios: [efectivo(caja.id, 1)] }))
			).rejects.toMatchObject({ status: 404 });
			for (const valores of [
				{ imputaciones: [{ comprobante_id: otra.factura.id, importe: 1 }] },
				{ medios: [efectivo(otra.caja.id, 1)] },
				{ medios: [{ tipo: 'cheque_tercero' as const, cheque_id: otra.cheque.id }] }
			]) {
				await expect(crear(orden(proveedor.id, valores))).rejects.toMatchObject({ status: 400 });
			}
		}));
});

describe('anularOrdenPagoTx', () => {
	it('borra movimientos, devuelve el cheque de tercero y anula el propio', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const proveedor = await crearProveedorDePrueba(tx);
			const banco = await crearCuenta(tx);
			const tercero = await crearChequeTercero(tx);
			const { id } = await crearOrdenPagoTx(
				tx,
				orden(proveedor.id, {
					medios: [propio(banco.id, 800), { tipo: 'cheque_tercero', cheque_id: tercero.id }]
				}),
				empresa.usuario
			);
			const anular = () => anularOrdenPagoTx(tx, { orden_id: id, motivo: 'Error' });
			await comoEmpresa(tx, ajena, empresa, () =>
				expect(anular()).rejects.toMatchObject({ status: 404 })
			);

			const [movimiento] = await tx.select().from(movimientos_fondos);
			await conciliarMovimientoTx(tx, movimiento, new Date());
			await expect(anular()).rejects.toMatchObject({ status: 400 });
			await conciliarMovimientoTx(tx, movimiento, null);

			expect(await anular()).toEqual({ proveedor: proveedor.id, cuentas: [banco.id] });
			expect(await movimientosDe(tx, id)).toEqual([]);
			expect(await chequesDe(tx)).toEqual([
				['77', 'en_cartera'],
				['100', 'anulado']
			]);
			await expect(anular()).rejects.toMatchObject({ status: 400 });
		}));
});

describe('cheques propios emitidos', () => {
	it('corrige y repone el cheque de una orden', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const proveedor = await crearProveedorDePrueba(tx);
			const banco = await crearCuenta(tx);
			const { id } = await crearOrdenPagoTx(
				tx,
				orden(proveedor.id, { medios: [propio(banco.id, 800)] }),
				empresa.usuario
			);
			const [cheque] = await tx.select().from(cheques);
			const datos = { cheque_id: cheque.id, numero: '101', fecha_pago: hoy, electronico: false };
			await comoEmpresa(tx, ajena, empresa, () =>
				expect(corregirChequePropioTx(tx, datos, ajena.usuario)).rejects.toMatchObject({
					status: 404
				})
			);
			await corregirChequePropioTx(tx, datos, empresa.usuario);
			await expect(reponerChequeTx(tx, datos, empresa.usuario)).rejects.toMatchObject({
				status: 400
			});
			await reponerChequeTx(tx, { ...datos, numero: '102' }, empresa.usuario);
			expect(await chequesDe(tx)).toEqual([
				['101', 'caducado'],
				['102', 'emitido']
			]);
			expect(await movimientosDe(tx, id)).toEqual([[banco.id, -800, false]]);
			await anularOrdenPagoTx(tx, { orden_id: id, motivo: 'Error' });
			expect(await chequesDe(tx)).toEqual([
				['101', 'caducado'],
				['102', 'anulado']
			]);
		}));
});
