import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { conDb } from '#lib/server/db/prueba-datos.ts';
import { crearInsumoDePrueba, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import type { Tx } from '#lib/server/db/index.ts';
import { lugares, orden_entrega_lineas, ordenes_entrega } from '#lib/server/db/schema/index.ts';
import { comprobantesEntrega, leerArchivosEntrega, registrarEntrega } from './comprobantes.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

const objetos = vi.hoisted(() => new Map<string, Buffer>());
vi.mock('#lib/server/almacenamiento.ts', () => ({
	guardarObjeto: async (clave: string, contenido: Buffer) => void objetos.set(clave, contenido),
	leerObjeto: async (clave: string) => objetos.get(clave),
	eliminarObjeto: async (clave: string) => void objetos.delete(clave)
}));

beforeEach(() => objetos.clear());

async function imagen(ancho: number) {
	const contenido = await sharp({
		create: { width: ancho, height: 20, channels: 4, background: '#123456' }
	})
		.png()
		.toBuffer();
	return new File([new Uint8Array(contenido)], 'imagen.png', { type: 'image/png' });
}

async function escenario(tx: Tx, empresa: EmpresaDePrueba) {
	const insumo = await crearInsumoDePrueba(tx);
	const [lugar] = await tx
		.insert(lugares)
		.values({ nombre: 'Centro', contacto_id: empresa.cliente.id, deposito_id: empresa.deposito.id })
		.returning();
	const [orden] = await tx
		.insert(ordenes_entrega)
		.values({
			numero: 1,
			lugar_id: lugar.id,
			deposito_id: empresa.deposito.id,
			estado: 'en_vehiculo'
		})
		.returning();
	const [linea] = await tx
		.insert(orden_entrega_lineas)
		.values({
			orden_entrega_id: orden.id,
			posicion: 0,
			insumo_id: insumo.id,
			unidad: 'un',
			cantidad: 2,
			cantidad_preparada: 2
		})
		.returning();
	const datos = (cantidad = 2) => ({
		id: orden.id,
		clave: randomUUID(),
		usuario_id: empresa.usuario.id,
		entregada_at: new Date(),
		recibio: 'Eva',
		lineas: [{ linea_id: linea.id, cantidad }]
	});
	const actor = {
		acceso: { usuarioId: empresa.usuario.id, todos: true },
		empleadoId: empresa.empleado.id
	};
	return { id: orden.id, datos, actor };
}

describe('comprobantes de la entrega', () => {
	it('guarda la firma y las fotos achicadas, una sola vez aunque se repita el envío', () =>
		conDb(async ({ tx, empresa }) => {
			const { id, datos, actor } = await escenario(tx, empresa);
			const archivos = [
				{ categoria: 'firma_recibe' as const, archivo: await imagen(1000) },
				{ categoria: 'entrega' as const, archivo: await imagen(3000) }
			];
			const envio = datos();
			await registrarEntrega(envio, archivos, actor);
			await registrarEntrega(envio, archivos, actor);
			const comprobantes = await comprobantesEntrega(id, tx);
			expect(comprobantes.map((c) => c.categoria)).toEqual(['firma_recibe', 'entrega']);
			expect(objetos.size).toBe(3);
			const anchos = await Promise.all(
				comprobantes.map(async (c) => (await sharp(objetos.get(c.clave)).metadata()).width)
			);
			expect(anchos).toEqual([800, 1600]);
		}));

	it('si la entrega se rechaza no deja archivos sueltos', () =>
		conDb(async ({ tx, empresa }) => {
			const { id, datos, actor } = await escenario(tx, empresa);
			const archivos = [{ categoria: 'entrega' as const, archivo: await imagen(100) }];
			await expect(registrarEntrega(datos(5), archivos, actor)).rejects.toMatchObject({
				status: 400
			});
			await expect(
				registrarEntrega(
					datos(),
					[{ categoria: 'entrega', archivo: new File(['x'], 'x.png', { type: 'image/png' }) }],
					actor
				)
			).rejects.toMatchObject({ status: 400 });
			expect(objetos.size).toBe(0);
			expect(await comprobantesEntrega(id, tx)).toEqual([]);
		}));
});

describe('archivos recibidos', () => {
	const cuerpo = (...campos: [string, string][]) => {
		const datos = new FormData();
		for (const [campo, tipo] of campos) datos.append(campo, new File(['x'], 'x', { type: tipo }));
		return datos;
	};

	it('distingue firmas y fotos', () => {
		const archivos = leerArchivosEntrega(
			cuerpo(['fotos', 'image/jpeg'], ['firma_entrega', 'image/png'], ['firma', 'image/png'])
		);
		expect(archivos.map((a) => a.categoria)).toEqual(['firma_recibe', 'firma_entrega', 'entrega']);
	});

	it('rechaza otros formatos y fotos de más', () => {
		expect(() => leerArchivosEntrega(cuerpo(['firma', 'text/html']))).toThrow();
		const foto: [string, string] = ['fotos', 'image/jpeg'];
		expect(() => leerArchivosEntrega(cuerpo(foto, foto, foto, foto, foto))).toThrow();
	});
});
