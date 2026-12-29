import { expect, it, vi } from 'vitest';
import { conDb, crearEstado, crearPedidoDePrueba } from '#lib/server/db/prueba-datos.ts';
import { fechaDesdeInput } from '#lib/utils/fechas.ts';
import { resumenEntregas } from './inicio.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

it('cuenta vencidas y de la semana según la fecha argentina', () =>
	conDb(async ({ tx, empresa }) => {
		const estado = await crearEstado(tx, 'pendiente');
		for (const fecha of ['2026-03-09', '2026-03-10', '2026-03-16', '2026-03-17']) {
			await crearPedidoDePrueba(tx, {
				contacto_id: empresa.cliente.id,
				estado_id: estado.id,
				fecha_entrega_prometida: fechaDesdeInput(fecha)
			});
		}
		const esperado = { entregasVencidas: 1, entregasSemana: 2 };
		expect(await resumenEntregas(new Date('2026-03-10T15:00:00Z'))).toEqual(esperado);
		expect(await resumenEntregas(new Date('2026-03-11T01:30:00Z'))).toEqual(esperado);
	}));

it('las fechas viejas guardadas a las 00:00 UTC cuentan por su día', () =>
	conDb(async ({ tx, empresa }) => {
		const estado = await crearEstado(tx, 'pendiente');
		for (const dia of ['2026-03-09', '2026-03-10', '2026-03-16', '2026-03-17']) {
			await crearPedidoDePrueba(tx, {
				contacto_id: empresa.cliente.id,
				estado_id: estado.id,
				fecha_entrega_prometida: new Date(`${dia}T00:00:00Z`)
			});
		}
		expect(await resumenEntregas(new Date('2026-03-10T15:00:00Z'))).toEqual({
			entregasVencidas: 1,
			entregasSemana: 2
		});
	}));
