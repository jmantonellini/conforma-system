import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { conDatosConfirmados, crearProveedorDePrueba } from '#lib/server/db/prueba.ts';
import {
	comprobantes_compra,
	orden_pago_imputaciones,
	ordenes_pago
} from '#lib/server/db/schema/index.ts';
import { anularComprobanteTx } from './compras.server';

const preparar = () =>
	db.transaction(async (tx) => {
		const proveedor = await crearProveedorDePrueba(tx);
		const [comprobante] = await tx
			.insert(comprobantes_compra)
			.values({ proveedor_id: proveedor.id, tipo: 'FA', fecha: new Date(), total: 100 })
			.returning();
		return comprobante;
	});

const anular = (id: number) => db.transaction((tx) => anularComprobanteTx(tx, id));

const anulado = async (id: number) =>
	(await db.select().from(comprobantes_compra).where(eq(comprobantes_compra.id, id)))[0].anulado;

describe('anularComprobanteTx', () => {
	it('anula un comprobante sin pagos', () =>
		conDatosConfirmados(async () => {
			const comprobante = await preparar();
			await expect(anular(comprobante.id)).resolves.toBe(comprobante.proveedor_id);
			expect(await anulado(comprobante.id)).toBe(true);
		}));

	it('espera a la orden de pago en curso y la tiene en cuenta', () =>
		conDatosConfirmados(async () => {
			const comprobante = await preparar();
			const { promise: enCurso, resolve: avisar } = Promise.withResolvers<void>();
			const pago = db.transaction(async (tx) => {
				await tx
					.select({ id: comprobantes_compra.id })
					.from(comprobantes_compra)
					.where(eq(comprobantes_compra.id, comprobante.id))
					.for('update');
				const [orden] = await tx
					.insert(ordenes_pago)
					.values({
						numero: 1,
						proveedor_id: comprobante.proveedor_id,
						fecha: new Date(),
						total: 100
					})
					.returning();
				await tx.insert(orden_pago_imputaciones).values({
					orden_pago_id: orden.id,
					comprobante_id: comprobante.id,
					importe: 100
				});
				avisar();
				await new Promise((listo) => setTimeout(listo, 300));
			});
			await enCurso;
			await expect(anular(comprobante.id)).rejects.toMatchObject({ status: 400 });
			await pago;
			expect(await anulado(comprobante.id)).toBe(false);
		}));
});
