import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import type { EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	comoEmpresa,
	conDb,
	crearEstado,
	crearPedidoDePrueba
} from '#lib/server/db/prueba-datos.ts';
import { buscarRecepcion, guardarRecepcionTx } from './recepciones.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

async function preparar(tx: Tx, empresa: EmpresaDePrueba) {
	const estado = await crearEstado(tx, 'ingresado');
	const pedido = await crearPedidoDePrueba(tx, {
		contacto_id: empresa.cliente.id,
		estado_id: estado.id,
		tipo_cambio: 1000
	});
	const guardar = (flete_pagado: number | null, permitido = true, recepcion_id?: number) =>
		guardarRecepcionTx(
			tx,
			{
				tipo: 'pedido',
				entidad_id: pedido.id,
				recepcion_id,
				fecha_recepcion: '2026-12-01',
				llego_por: '',
				numero_guia: '',
				estado_pieza: 'Sana',
				flete_pagado
			},
			{ usuarioId: empresa.usuario.id, cargaFlete: true, puedeSumarFlete: async () => permitido }
		);
	return { pedido, guardar };
}

describe('guardar recepción', () => {
	it('registra una sola recepción y suma el flete', () =>
		conDb(async ({ tx, empresa }) => {
			const { pedido, guardar } = await preparar(tx, empresa);
			expect((await guardar(25000))?.documento).toMatchObject({ id: pedido.id });
			await expect(guardar(25000)).rejects.toMatchObject({ status: 409 });
			const recepcion = await buscarRecepcion({ pedidoId: pedido.id });
			expect(await guardar(25000, true, recepcion!.id)).toBeNull();
		}));

	it('exige permiso para sumar el flete', () =>
		conDb(async ({ tx, empresa }) => {
			const { guardar } = await preparar(tx, empresa);
			await expect(guardar(25000, false)).rejects.toMatchObject({ status: 403 });
		}));

	it('rechaza el pedido de otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const otro = await comoEmpresa(tx, ajena, empresa, () => preparar(tx, ajena));
			await expect(otro.guardar(null)).rejects.toMatchObject({ status: 404 });
		}));
});
