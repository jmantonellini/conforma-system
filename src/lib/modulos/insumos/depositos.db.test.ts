import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { crearInsumoDePrueba } from '#lib/server/db/prueba.ts';
import { conDb } from '#lib/server/db/prueba-datos.ts';
import { depositos } from '#lib/server/db/schema/index.ts';
import {
	depositosActivos,
	eliminarDepositoTx,
	guardarDepositoTx,
	listarDepositosTx,
	marcarPredeterminadoTx,
	stockPorDeposito,
	transferirEntreDepositosTx
} from './depositos.server';
import { registrarMovimientoInsumoTx } from './inventario.server';

const norte = async (tx: Tx, activo = true) =>
	(await tx.insert(depositos).values({ codigo: 'NOR', nombre: 'Norte', activo }).returning())[0];

const valores = { codigo: 'NOR', nombre: 'Norte', direccion: null, activo: false };

describe('depósitos de insumos', () => {
	it('deja un solo predeterminado, que no se desactiva ni se borra', () =>
		conDb(async ({ tx, empresa }) => {
			const inactivo = await norte(tx, false);
			await expect(marcarPredeterminadoTx(tx, inactivo.id)).rejects.toMatchObject({
				status: 400
			});
			await guardarDepositoTx(tx, inactivo.id, { ...valores, activo: true });
			await marcarPredeterminadoTx(tx, inactivo.id);
			const marcados = await tx.select().from(depositos).where(eq(depositos.predeterminado, true));
			expect(marcados.map((d) => d.id)).toEqual([inactivo.id]);
			await expect(guardarDepositoTx(tx, inactivo.id, valores)).rejects.toMatchObject({
				status: 400
			});
			await expect(eliminarDepositoTx(tx, inactivo.id)).rejects.toMatchObject({ status: 400 });
			await eliminarDepositoTx(tx, empresa.deposito.id);
		}));

	it('con movimientos no se borra', () =>
		conDb(async ({ tx, empresa }) => {
			const deposito = await norte(tx);
			const insumo = await crearInsumoDePrueba(tx);
			await registrarMovimientoInsumoTx(tx, {
				insumo_id: insumo.id,
				tipo: 'ingreso',
				cantidad: 1,
				deposito_id: deposito.id,
				empleado_id: empresa.empleado.id,
				usuario_id: empresa.usuario.id,
				motivo: 'Prueba'
			});
			await expect(eliminarDepositoTx(tx, deposito.id)).rejects.toMatchObject({ status: 400 });
		}));

	it('no edita, marca ni borra depósitos de otra empresa', () =>
		conDb(async ({ tx, ajena }) => {
			const id = ajena.deposito.id;
			await expect(guardarDepositoTx(tx, id, valores)).rejects.toMatchObject({ status: 404 });
			await expect(marcarPredeterminadoTx(tx, id)).rejects.toMatchObject({ status: 404 });
			await expect(eliminarDepositoTx(tx, id)).rejects.toMatchObject({ status: 404 });
		}));
});

describe('consultas y transferencias', () => {
	it('no repite código ni nombre y transfiere con un empleado activo propio', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const deposito = await norte(tx);
			await expect(
				guardarDepositoTx(tx, undefined, { ...valores, nombre: 'Otro', activo: true })
			).rejects.toMatchObject({ status: 400 });
			await expect(
				guardarDepositoTx(tx, undefined, { ...valores, codigo: 'OTR', activo: true })
			).rejects.toMatchObject({ status: 400 });
			const insumo = await crearInsumoDePrueba(tx);
			await registrarMovimientoInsumoTx(tx, {
				insumo_id: insumo.id,
				tipo: 'ingreso',
				cantidad: 5,
				empleado_id: empresa.empleado.id,
				usuario_id: empresa.usuario.id,
				motivo: 'Prueba'
			});
			const datos = {
				insumo_id: insumo.id,
				origen_id: empresa.deposito.id,
				destino_id: deposito.id,
				cantidad: 2,
				empleado_id: empresa.empleado.id,
				usuario_id: empresa.usuario.id
			};
			await expect(
				transferirEntreDepositosTx(tx, { ...datos, empleado_id: ajena.empleado.id })
			).rejects.toMatchObject({ status: 400 });
			await expect(
				transferirEntreDepositosTx(tx, { ...datos, destino_id: ajena.deposito.id })
			).rejects.toMatchObject({ status: 400 });
			await transferirEntreDepositosTx(tx, datos);
			expect((await stockPorDeposito(tx, insumo.id)).map((f) => f.stock)).toEqual([3, 2]);
			expect((await listarDepositosTx(tx)).map((d) => d.id)).toEqual([
				empresa.deposito.id,
				deposito.id
			]);
			expect(await depositosActivos(tx)).toHaveLength(2);
		}));
});
