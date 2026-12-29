import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { crearProveedorDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, conDb } from '#lib/server/db/prueba-datos.ts';
import {
	chequeras,
	cheques,
	comprobante_compra_cuentas,
	comprobantes_compra,
	cuentas_automaticas,
	cuentas_contables,
	cuentas_fondos,
	movimientos_fondos,
	proveedores,
	recibos
} from '#lib/server/db/schema/index.ts';
import { crearChequeraTx, eliminarChequeraTx, inutilizarChequeTx } from './chequeras.server';
import { cuentasDeClientes, pendientesPorCliente } from './cobranzas.server';
import { cuentasDeProveedores } from './compras-listado.server';
import {
	condicionesDeProveedor,
	crearComprobanteTx,
	crearProveedorRapidoTx,
	editarComprobanteTx,
	guardarDatosFiscalesTx
} from './compras.server';
import type { DatosComprobante } from './compras.schema';
import {
	asignarCuentaMovimientoTx,
	crearPlanBasicoTx,
	guardarCuentaAutomaticaTx,
	guardarCuentaContableTx
} from './contabilidad.server';
import { aplicarExtractoTx } from './extractos.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function crearCuentaContable(tx: Tx, codigo = '1.1') {
	const [cuenta] = await tx
		.insert(cuentas_contables)
		.values({ codigo, nombre: codigo, tipo: 'egreso', categoria: 'insumos' })
		.returning();
	return cuenta;
}

async function crearBanco(tx: Tx) {
	const [cuenta] = await tx
		.insert(cuentas_fondos)
		.values({ nombre: `Banco ${Math.random()}`, tipo: 'banco' })
		.returning();
	return cuenta;
}

const comprobante = (
	proveedor_id: number,
	valores: Partial<DatosComprobante> = {}
): DatosComprobante => ({
	proveedor_id,
	tipo: 'FA',
	punto_venta: 1,
	numero: 1,
	fecha: '2026-01-10',
	moneda: 'ARS',
	neto_gravado: 100,
	iva_21: 21,
	iva_105: 0,
	iva_27: 0,
	no_gravado: 0,
	exento: 0,
	percepcion_iva: 0,
	percepcion_iibb: 0,
	otros_impuestos: 0,
	categoria: 'otros',
	descripcion: '',
	regimen_ganancias: '',
	imputaciones: [],
	...valores
});

describe('comprobantes de compra', () => {
	it('crea, edita, sugiere cuenta y suma la deuda del proveedor', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const proveedor = await crearProveedorDePrueba(tx);
			const cuenta = await crearCuentaContable(tx);
			const imputaciones = [{ cuenta_id: cuenta.id, importe: 100 }];
			const { id } = await crearComprobanteTx(
				tx,
				comprobante(proveedor.id, { imputaciones }),
				empresa.usuario.id
			);
			await expect(
				crearComprobanteTx(tx, comprobante(proveedor.id), empresa.usuario.id)
			).rejects.toMatchObject({ status: 400 });
			await expect(
				crearComprobanteTx(
					tx,
					comprobante(proveedor.id, { numero: 2, neto_gravado: 0, iva_21: 0 }),
					empresa.usuario.id
				)
			).rejects.toMatchObject({ status: 400 });
			await editarComprobanteTx(
				tx,
				{ id, ...comprobante(proveedor.id, { neto_gravado: 200, iva_21: 42 }) },
				empresa.usuario.id
			);
			const [editado] = await tx.select().from(comprobantes_compra);
			expect([editado.total, editado.categoria]).toEqual([242, 'otros']);
			expect(await tx.select().from(comprobante_compra_cuentas)).toHaveLength(0);
			await editarComprobanteTx(
				tx,
				{ id, ...comprobante(proveedor.id, { imputaciones }) },
				empresa.usuario.id
			);
			expect(await condicionesDeProveedor(tx, proveedor.id)).toMatchObject({
				cuenta_sugerida: cuenta.id
			});
			expect(await cuentasDeProveedores('')).toMatchObject([
				{ proveedor_id: proveedor.id, saldo: { ARS: 121, USD: 0 } }
			]);

			const otro = await comoEmpresa(tx, ajena, empresa, () => crearProveedorDePrueba(tx));
			await expect(
				crearComprobanteTx(tx, comprobante(otro.id), empresa.usuario.id)
			).rejects.toMatchObject({ status: 404 });
			expect(await condicionesDeProveedor(tx, otro.id)).toBeNull();
		}));
});

describe('proveedores', () => {
	it('carga rápido por CUIT y no toca datos fiscales ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const datos = {
				cuit: '20111111112',
				razon_social: 'Acero',
				condicion_iva: 'responsable_inscripto' as const,
				regimen_ganancias: ''
			};
			const id = await crearProveedorRapidoTx(tx, datos);
			expect(await crearProveedorRapidoTx(tx, datos)).toBe(id);
			await expect(crearProveedorRapidoTx(tx, { ...datos, cuit: '123' })).rejects.toMatchObject({
				status: 400
			});

			const otro = await comoEmpresa(tx, ajena, empresa, () => crearProveedorDePrueba(tx));
			await guardarDatosFiscalesTx(tx, {
				id: otro.id,
				condicion_iva: 'monotributo',
				regimen_ganancias: '',
				excluido_ganancias: true,
				cbu: '',
				alias: ''
			});
			const [intacto] = await comoEmpresa(tx, ajena, empresa, () =>
				tx.select().from(proveedores).where(eq(proveedores.id, otro.id))
			);
			expect(intacto.excluido_ganancias).toBe(false);
		}));
});

describe('contabilidad', () => {
	it('arma el plan, guarda cuentas y rechaza ids ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const ajenaContable = await comoEmpresa(tx, ajena, empresa, () => crearCuentaContable(tx));
			await crearPlanBasicoTx(tx);
			await expect(crearPlanBasicoTx(tx)).rejects.toMatchObject({ status: 400 });
			const nueva = {
				codigo: '9.9',
				nombre: 'Nueva',
				tipo: 'egreso' as const,
				padre_id: null,
				categoria: null,
				activa: true
			};
			await guardarCuentaContableTx(tx, nueva);
			await expect(guardarCuentaContableTx(tx, nueva)).rejects.toMatchObject({ status: 400 });
			await expect(
				guardarCuentaContableTx(tx, { ...nueva, codigo: '9.8', padre_id: ajenaContable.id })
			).rejects.toMatchObject({ status: 400 });
			await expect(
				guardarCuentaContableTx(tx, { ...nueva, codigo: '9.7', id: ajenaContable.id })
			).rejects.toMatchObject({ status: 404 });
			await expect(
				guardarCuentaAutomaticaTx(tx, { rol: 'proveedores', cuenta_id: ajenaContable.id })
			).rejects.toThrow();
			await guardarCuentaAutomaticaTx(tx, { rol: 'proveedores', cuenta_id: null });
			const roles = await tx.select().from(cuentas_automaticas);
			expect(roles.map((r) => r.rol)).not.toContain('proveedores');

			const movimiento = await comoEmpresa(tx, ajena, empresa, async () => {
				const banco = await crearBanco(tx);
				const [creado] = await tx
					.insert(movimientos_fondos)
					.values({ cuenta_id: banco.id, fecha: new Date(), importe: -10, tipo: 'egreso' })
					.returning();
				return creado;
			});
			await expect(
				asignarCuentaMovimientoTx(tx, { id: movimiento.id, cuenta_id: ajenaContable.id })
			).rejects.toMatchObject({ status: 404 });
		}));
});

describe('chequeras', () => {
	it('no superpone rangos ni toca las de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const banco = await crearBanco(tx);
			const datos = { cuenta_id: banco.id, desde: 1, hasta: 10 };
			await crearChequeraTx(tx, datos, empresa.usuario.id);
			await expect(crearChequeraTx(tx, datos, empresa.usuario.id)).rejects.toMatchObject({
				status: 400
			});
			const [chequera] = await tx.select().from(chequeras);
			const marca = { chequera_id: chequera.id, numero: 3, inutilizado: true };
			expect(await inutilizarChequeTx(tx, marca)).toBe(banco.id);
			await expect(inutilizarChequeTx(tx, { ...marca, numero: 11 })).rejects.toMatchObject({
				status: 400
			});

			await comoEmpresa(tx, ajena, empresa, async () => {
				await expect(inutilizarChequeTx(tx, marca)).rejects.toMatchObject({ status: 404 });
				await expect(eliminarChequeraTx(tx, chequera.id)).rejects.toMatchObject({ status: 404 });
				await expect(crearChequeraTx(tx, datos, ajena.usuario.id)).rejects.toMatchObject({
					status: 400
				});
			});
			expect(await eliminarChequeraTx(tx, chequera.id)).toBe(banco.id);
		}));
});

describe('aplicarExtractoTx', () => {
	it('crea, saltea repetidos y rechaza cuentas y movimientos ajenos', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const banco = await crearBanco(tx);
			const linea = {
				referencia: 'r1',
				fecha: '2026-01-10',
				descripcion: 'Comisión',
				importe: -50,
				accion: 'crear' as const
			};
			const aplicar = (cuenta_id: number, lineas: (typeof linea)[] | object[]) =>
				aplicarExtractoTx(
					tx,
					{ cuenta_id, lineas: lineas as (typeof linea)[] },
					empresa.usuario.id
				);
			expect(await aplicar(banco.id, [linea])).toMatchObject({ creados: 1, repetidos: 0 });
			expect(await aplicar(banco.id, [linea])).toMatchObject({ creados: 0, repetidos: 1 });

			const [otroBanco, otroMovimiento] = await comoEmpresa(tx, ajena, empresa, async () => {
				const cuenta = await crearBanco(tx);
				const [creado] = await tx
					.insert(movimientos_fondos)
					.values({ cuenta_id: cuenta.id, fecha: new Date(), importe: -50, tipo: 'egreso' })
					.returning();
				return [cuenta, creado] as const;
			});
			await expect(aplicar(otroBanco.id, [linea])).rejects.toMatchObject({ status: 400 });
			await expect(
				aplicar(banco.id, [
					{ ...linea, referencia: 'r2', accion: 'conciliar', movimiento_id: otroMovimiento.id }
				])
			).rejects.toMatchObject({ status: 400 });
		}));
});

describe('cuentas corrientes', () => {
	it('resta lo que está a cuenta y suma los cheques rechazados', () =>
		conDb(async ({ tx, empresa }) => {
			const contacto_id = empresa.cliente.id;
			await tx
				.insert(recibos)
				.values({ numero: 1, contacto_id, fecha: new Date(), total: 40, moneda: 'ARS' });
			await tx.insert(cheques).values({
				banco: 'Nación',
				numero: '1',
				fecha_pago: new Date(),
				importe: 100,
				estado: 'rechazado',
				contacto_id
			});
			expect(await cuentasDeClientes({ busqueda: '' })).toMatchObject([
				{ contacto_id, neto: { ARS: 60, USD: 0 }, rechazados: 100 }
			]);
			expect(await pendientesPorCliente({ busqueda: '' })).toMatchObject([
				{ contacto_id, saldo: -40, clase: 'recibo' }
			]);
		}));
});
