import { expect, it, vi } from 'vitest';
import { comoEmpresa, conDb, crearEstado } from '#lib/server/db/prueba-datos.ts';
import {
	cotizaciones,
	lineas_cotizacion,
	logs_sistema,
	notas_cotizacion
} from '#lib/server/db/schema/index.ts';
import { detalleCotizacion, historialCotizacion, notasCotizacion } from './consultas.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

it('el detalle oculta importes sin permiso y no muestra nada a otra empresa', () =>
	conDb(async ({ tx, empresa, ajena }) => {
		const estado = await crearEstado(tx, 'ingresada', 'cotizacion');
		const [{ id }] = await tx
			.insert(cotizaciones)
			.values({
				numero_cotizacion: 'C-1',
				contacto_id: empresa.cliente.id,
				descripcion: 'Escape',
				estado_id: estado.id,
				precio_total: 500
			})
			.returning();
		await tx.insert(lineas_cotizacion).values({
			cotizacion_id: id,
			es_personalizado: true,
			descripcion: 'Escape',
			precio_unitario: 500
		});
		await tx
			.insert(notas_cotizacion)
			.values({ cotizacion_id: id, usuario_id: empresa.usuario.id, contenido: 'Hola' });
		await tx.insert(logs_sistema).values({
			entidad: 'cotizacion',
			entidad_id: id,
			usuario_id: empresa.usuario.id,
			accion: 'edicion',
			detalles: 'Consulta actualizada'
		});

		const completo = await detalleCotizacion(tx, id, true);
		expect(completo.cotizacion.precio_total).toBe(500);
		expect(completo.lineas[0].precio_unitario).toBe(500);

		const oculto = await detalleCotizacion(tx, id, false);
		expect(oculto.cotizacion.precio_total).not.toBe(500);
		expect(oculto.lineas[0].precio_unitario).not.toBe(500);

		expect(await notasCotizacion(tx, id)).toMatchObject([{ autor: 'Ana Paz' }]);
		expect(await historialCotizacion(id)).toHaveLength(1);

		await comoEmpresa(tx, ajena, empresa, async () => {
			await expect(detalleCotizacion(tx, id, true)).rejects.toMatchObject({ status: 404 });
			expect(await notasCotizacion(tx, id)).toEqual([]);
			expect(await historialCotizacion(id)).toEqual([]);
		});
	}));
