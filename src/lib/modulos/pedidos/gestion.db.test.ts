import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { db, type Tx } from '#lib/server/db/index.ts';
import {
	comoEmpresa,
	conDb,
	crearEstado,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import { conDatosConfirmados, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import { contactos, pagos, pedidos } from '#lib/server/db/schema/index.ts';
import { cambiarTipoTrabajoTx, guardarEntregaTx } from './entrega.server';
import { bloquearPedidoTx } from './envios.server';
import {
	editarDatosPedidoTx,
	eliminarPedidoServicio,
	liberarEnvioTx,
	retenerEnvioTx
} from './gestion.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function crear(tx: Tx, empresa: EmpresaDePrueba) {
	const estado = await crearEstado(tx, 'ingresado');
	return crearPedidoDePrueba(tx, { contacto_id: empresa.cliente.id, estado_id: estado.id });
}

const leer = async (tx: Tx, id: number) =>
	(await tx.select().from(pedidos).where(eq(pedidos.id, id)))[0];

const datos = (id: number) => ({
	id,
	factura: 'A-1',
	fecha_entrega_prometida: null,
	observaciones: null
});

const entrega = { direccion: 'Calle 1' } as Parameters<typeof guardarEntregaTx>[1]['entrega'];

describe('gestión del pedido', () => {
	it('edita datos, retiene, libera y elimina', () =>
		conDb(async ({ tx, empresa }) => {
			const usuario = empresa.usuario.id;
			const { id } = await crear(tx, empresa);
			await editarDatosPedidoTx(tx, datos(id), usuario);
			await expect(retenerEnvioTx(tx, { id, motivo: 'otro' }, usuario)).rejects.toMatchObject({
				status: 400
			});
			await retenerEnvioTx(tx, { id, motivo: 'otro', nota: 'Espera' }, usuario);
			expect(await leer(tx, id)).toMatchObject({
				factura: 'A-1',
				envio_retenido_motivo: 'otro',
				envio_retenido_nota: 'Espera'
			});
			await liberarEnvioTx(tx, id, usuario);
			expect((await leer(tx, id)).envio_retenido_motivo).toBeNull();

			await tx.insert(pagos).values({ pedido_id: id, monto: 1, moneda: 'ARS', monto_aplicado: 1 });
			await expect(eliminarPedidoServicio(tx, id)).rejects.toMatchObject({ status: 400 });
			await tx.delete(pagos).where(eq(pagos.pedido_id, id));
			await eliminarPedidoServicio(tx, id);
			expect(await leer(tx, id)).toBeUndefined();
		}));

	it('espera a quien tiene el pedido antes de decidir si se puede borrar', () =>
		conDatosConfirmados(async (empresa) => {
			const { id } = await db.transaction((tx) => crear(tx, empresa));
			let borrado: Promise<unknown> = Promise.resolve();
			await db.transaction(async (tx) => {
				await bloquearPedidoTx(tx, id);
				await tx
					.insert(pagos)
					.values({ pedido_id: id, monto: 1, moneda: 'ARS', monto_aplicado: 1 });
				borrado = db
					.transaction((otra) => eliminarPedidoServicio(otra, id))
					.catch((error: unknown) => error);
				await new Promise((listo) => setTimeout(listo, 300));
			});
			expect(await borrado).toMatchObject({ status: 400 });
		}));

	it('guarda la entrega en el contacto solo con permiso', () =>
		conDb(async ({ tx, empresa }) => {
			const { id } = await crear(tx, empresa);
			const guardar = (permitido: boolean) =>
				guardarEntregaTx(
					tx,
					{ pedidoId: id, entrega },
					{ guardarEnContacto: true, puedeEditarContacto: async () => permitido },
					empresa.usuario.id
				);
			await expect(guardar(false)).rejects.toMatchObject({ status: 403 });
			await guardar(true);
			const [contacto] = await tx
				.select()
				.from(contactos)
				.where(eq(contactos.id, empresa.cliente.id));
			expect(contacto.entrega_direccion).toBe('Calle 1');
		}));

	it('rechaza pedidos de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const usuario = empresa.usuario.id;
			const { id } = await comoEmpresa(tx, ajena, empresa, () => crear(tx, ajena));
			const no = { status: 404 };

			await expect(editarDatosPedidoTx(tx, datos(id), usuario)).rejects.toMatchObject(no);
			await expect(
				retenerEnvioTx(tx, { id, motivo: 'otro', nota: 'x' }, usuario)
			).rejects.toMatchObject(no);
			await expect(cambiarTipoTrabajoTx(tx, id, 'reparacion', usuario)).rejects.toMatchObject(no);
			await expect(
				guardarEntregaTx(
					tx,
					{ pedidoId: id, entrega },
					{ guardarEnContacto: false, puedeEditarContacto: async () => true },
					usuario
				)
			).rejects.toMatchObject(no);
			await liberarEnvioTx(tx, id, usuario);
			await expect(eliminarPedidoServicio(tx, id)).rejects.toMatchObject(no);
			await comoEmpresa(tx, ajena, empresa, async () => {
				expect(await leer(tx, id)).toMatchObject({ factura: null, envio_retenido_motivo: null });
			});
		}));
});
