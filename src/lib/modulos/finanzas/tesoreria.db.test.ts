import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { conBaseDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa } from '#lib/server/db/prueba-datos.ts';
import {
	cheques,
	cuentas_contables,
	cuentas_fondos,
	movimientos_fondos
} from '#lib/server/db/schema/index.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import {
	conciliarMovimientosTx,
	depositarChequeTx,
	deshacerDepositoTx,
	eliminarMovimientoTx,
	guardarCuentaTx,
	rechazarChequeTx,
	registrarMovimientoManualTx,
	transferirTx,
	venderChequeTx
} from './tesoreria.server';
import type { DatosCuenta, DatosMovimiento } from './tesoreria.schema';

const hoy = fechaInput(new Date());

async function crearCuenta(tx: Tx, valores: Partial<typeof cuentas_fondos.$inferInsert> = {}) {
	const [cuenta] = await tx
		.insert(cuentas_fondos)
		.values({ nombre: `Banco ${Math.random()}`, tipo: 'banco', ...valores })
		.returning();
	return cuenta;
}

async function crearCheque(tx: Tx, valores: Partial<typeof cheques.$inferInsert> = {}) {
	const [cheque] = await tx
		.insert(cheques)
		.values({ banco: 'Nación', numero: '1', fecha_pago: new Date(), importe: 100, ...valores })
		.returning();
	return cheque;
}

const movimientos = async (tx: Tx) =>
	tx.select().from(movimientos_fondos).orderBy(movimientos_fondos.id);

const resumen = async (tx: Tx) =>
	(await movimientos(tx)).map((m) => [m.cuenta_id, m.tipo, m.importe, m.conciliado]);

const estadoCheque = async (tx: Tx, id: number) =>
	(await tx.select().from(cheques).where(eq(cheques.id, id)))[0].estado;

const manual = (cuenta_id: number, valores: Partial<DatosMovimiento> = {}): DatosMovimiento => ({
	cuenta_id,
	tipo: 'egreso',
	sentido: 'salida',
	fecha: hoy,
	importe: 100,
	descripcion: 'Flete',
	...valores
});

const cuentaNueva = (valores: Partial<DatosCuenta> = {}): DatosCuenta => ({
	nombre: 'Galicia',
	tipo: 'banco',
	moneda: 'ARS',
	banco: 'Galicia',
	numero: '',
	cbu: '',
	alias: '',
	activa: true,
	saldo_inicial: 500,
	...valores
});

describe('guardarCuentaTx', () => {
	it('crea, reemplaza el saldo inicial y valida nombre, tipo y empresa', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			await guardarCuentaTx(tx, cuentaNueva(), empresa.usuario);
			const [cuenta] = await tx.select().from(cuentas_fondos);
			await guardarCuentaTx(
				tx,
				cuentaNueva({ id: cuenta.id, saldo_inicial: 800 }),
				empresa.usuario
			);
			expect(await resumen(tx)).toEqual([[cuenta.id, 'ajuste', 800, true]]);
			await expect(guardarCuentaTx(tx, cuentaNueva(), empresa.usuario)).rejects.toMatchObject({
				status: 400
			});
			await expect(
				guardarCuentaTx(tx, cuentaNueva({ id: cuenta.id, moneda: 'USD' }), empresa.usuario)
			).rejects.toMatchObject({ status: 400 });
			const contable = await comoEmpresa(tx, ajena, empresa, async () => {
				await expect(
					guardarCuentaTx(tx, cuentaNueva({ id: cuenta.id }), ajena.usuario)
				).rejects.toMatchObject({ status: 404 });
				const [fila] = await tx
					.insert(cuentas_contables)
					.values({ codigo: '1', nombre: 'Caja', tipo: 'activo' })
					.returning();
				return fila;
			});
			await expect(
				guardarCuentaTx(
					tx,
					cuentaNueva({ nombre: 'Otra', cuenta_contable_id: contable.id }),
					empresa.usuario
				)
			).rejects.toMatchObject({ status: 400 });
		}));
});

describe('movimientos manuales y transferencias', () => {
	it('registra con el signo que corresponde y elimina, anulando el cheque suelto', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const caja = await crearCuenta(tx, { tipo: 'caja' });
			const banco = await crearCuenta(tx);
			const registrar = (datos: DatosMovimiento) =>
				registrarMovimientoManualTx(tx, datos, empresa.usuario);
			await registrar(manual(caja.id));
			await registrar(manual(caja.id, { tipo: 'ajuste', sentido: 'entrada' }));
			await registrar(
				manual(banco.id, { cheque: { numero: '5', fecha_pago: hoy, electronico: false } })
			);
			expect(await resumen(tx)).toEqual([
				[caja.id, 'egreso', -100, true],
				[caja.id, 'ajuste', 100, true],
				[banco.id, 'egreso', -100, false]
			]);
			await expect(
				registrar(
					manual(banco.id, {
						tipo: 'ingreso',
						cheque: { numero: '6', fecha_pago: hoy, electronico: false }
					})
				)
			).rejects.toMatchObject({ status: 400 });

			const [, , conCheque] = await movimientos(tx);
			await comoEmpresa(tx, ajena, empresa, async () => {
				await expect(registrar(manual(caja.id))).rejects.toMatchObject({ status: 400 });
				await expect(eliminarMovimientoTx(tx, conCheque.id)).rejects.toMatchObject({
					status: 404
				});
			});
			await conciliarMovimientosTx(tx, { ids: [conCheque.id], conciliado: true });
			expect(await estadoCheque(tx, conCheque.cheque_id!)).toBe('debitado');
			await expect(eliminarMovimientoTx(tx, conCheque.id)).rejects.toMatchObject({ status: 400 });
			await conciliarMovimientosTx(tx, { ids: [conCheque.id], conciliado: false });
			expect(await estadoCheque(tx, conCheque.cheque_id!)).toBe('emitido');
			expect(await eliminarMovimientoTx(tx, conCheque.id)).toEqual([banco.id]);
			expect(await estadoCheque(tx, conCheque.cheque_id!)).toBe('anulado');
		}));

	it('transfiere en dos puntas y las elimina juntas', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const caja = await crearCuenta(tx, { tipo: 'caja' });
			const dolares = await crearCuenta(tx, { moneda: 'USD' });
			const otra = await comoEmpresa(tx, ajena, empresa, () => crearCuenta(tx));
			const transferir = (destino_id: number, importe_destino?: number) =>
				transferirTx(
					tx,
					{
						origen_id: caja.id,
						destino_id,
						fecha: hoy,
						importe: 1000,
						importe_destino,
						descripcion: ''
					},
					empresa.usuario
				);
			await expect(transferir(caja.id)).rejects.toMatchObject({ status: 400 });
			await expect(transferir(dolares.id)).rejects.toMatchObject({ status: 400 });
			await expect(transferir(otra.id)).rejects.toMatchObject({ status: 400 });
			await transferir(dolares.id, 1);
			const [salida, entrada] = await movimientos(tx);
			expect([salida.importe, entrada.importe]).toEqual([-1000, 1]);
			expect([salida.contrapartida_id, entrada.contrapartida_id]).toEqual([entrada.id, salida.id]);
			expect(await eliminarMovimientoTx(tx, salida.id)).toEqual(
				expect.arrayContaining([caja.id, dolares.id])
			);
			expect(await movimientos(tx)).toEqual([]);
		}));
});

describe('cheques de terceros', () => {
	it('deposita, acredita al conciliar y deshace', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const banco = await crearCuenta(tx);
			const cheque = await crearCheque(tx);
			const datos = { cheque_id: cheque.id, cuenta_id: banco.id, fecha: hoy };
			await comoEmpresa(tx, ajena, empresa, () =>
				expect(depositarChequeTx(tx, datos, ajena.usuario)).rejects.toMatchObject({ status: 404 })
			);
			await depositarChequeTx(tx, datos, empresa.usuario);
			await expect(depositarChequeTx(tx, datos, empresa.usuario)).rejects.toMatchObject({
				status: 400
			});
			const [deposito] = await movimientos(tx);
			await expect(eliminarMovimientoTx(tx, deposito.id)).rejects.toMatchObject({ status: 400 });
			await conciliarMovimientosTx(tx, { ids: [deposito.id], conciliado: true });
			expect(await estadoCheque(tx, cheque.id)).toBe('acreditado');
			await expect(deshacerDepositoTx(tx, cheque.id)).rejects.toMatchObject({ status: 400 });
			await conciliarMovimientosTx(tx, { ids: [deposito.id], conciliado: false });
			expect(await deshacerDepositoTx(tx, cheque.id)).toBe(banco.id);
			expect(await estadoCheque(tx, cheque.id)).toBe('en_cartera');
			expect(await movimientos(tx)).toEqual([]);
		}));

	it('rechaza un cheque depositado y borra el depósito', () =>
		conBaseDePrueba(async ({ tx, empresa, ajena }) => {
			const banco = await crearCuenta(tx);
			const cheque = await crearCheque(tx);
			const rechazo = { cheque_id: cheque.id, fecha: hoy, motivo: 'Sin fondos' };
			await depositarChequeTx(
				tx,
				{ cheque_id: cheque.id, cuenta_id: banco.id, fecha: hoy },
				empresa.usuario
			);
			await comoEmpresa(tx, ajena, empresa, () =>
				expect(rechazarChequeTx(tx, rechazo)).rejects.toMatchObject({ status: 404 })
			);
			expect(await rechazarChequeTx(tx, rechazo)).toBe(banco.id);
			expect(await estadoCheque(tx, cheque.id)).toBe('rechazado');
			expect(await movimientos(tx)).toEqual([]);
			await expect(rechazarChequeTx(tx, rechazo)).rejects.toMatchObject({ status: 400 });
		}));

	it('vende un cheque registrando el costo y permite deshacerlo', () =>
		conBaseDePrueba(async ({ tx, empresa }) => {
			const banco = await crearCuenta(tx);
			const cheque = await crearCheque(tx);
			const venta = {
				cheque_id: cheque.id,
				cuenta_id: banco.id,
				fecha: hoy,
				acreditado: 90,
				entidad: 'Mutual'
			};
			await expect(
				venderChequeTx(tx, { ...venta, acreditado: 101 }, empresa.usuario)
			).rejects.toMatchObject({ status: 400 });
			await venderChequeTx(tx, venta, empresa.usuario);
			expect(await resumen(tx)).toEqual([
				[banco.id, 'venta_cheque', 100, false],
				[banco.id, 'gasto_bancario', -10, false]
			]);
			await deshacerDepositoTx(tx, cheque.id);
			expect(await estadoCheque(tx, cheque.id)).toBe('en_cartera');
		}));
});
