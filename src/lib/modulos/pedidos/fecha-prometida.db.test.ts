import { expect, it, vi } from 'vitest';
import { getPedidosListado } from './pedidos.server';
import { generarReporte } from '#lib/modulos/reportes/reportes.server.ts';
import { conDb, crearEstado, crearPedidoDePrueba } from '#lib/server/db/prueba-datos.ts';
import { fechaDesdeInput, fechaInput, sumarDias } from '#lib/utils/fechas.ts';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

it('atrasados y próximos comparan la fecha prometida por día calendario', () =>
	conDb(async ({ tx, empresa }) => {
		const estado = await crearEstado(tx, 'pendiente');
		const hoy = fechaInput();
		const crear = async (fecha_entrega_prometida: Date) =>
			(
				await crearPedidoDePrueba(tx, {
					contacto_id: empresa.cliente.id,
					estado_id: estado.id,
					fecha_entrega_prometida
				})
			).id;
		const utc = (dias: number) => new Date(`${sumarDias(hoy, dias)}T00:00:00Z`);
		const atrasados = [await crear(utc(-1)), await crear(fechaDesdeInput(sumarDias(hoy, -1)))];
		const proximos = [await crear(utc(0)), await crear(utc(6))];
		await crear(utc(7));

		const ids = async (entrega: 'atrasados' | 'proximos') =>
			(await getPedidosListado({ entrega, limit: 100 })).data.map((p) => p.id).sort();
		expect(await ids('atrasados')).toEqual(atrasados.sort());
		expect(await ids('proximos')).toEqual(proximos.sort());

		const reporte = await generarReporte('ventas', { desde: hoy, hasta: hoy }, true);
		expect(reporte.indicadores.find((i) => i.etiqueta === 'Entregas atrasadas')?.valor).toBe(2);
	}));
