import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import {
	comoEmpresa,
	conDb,
	crearClienteDePrueba,
	crearFacturaDePrueba
} from '#lib/server/db/prueba-datos.ts';
import { depositos, empleados, lugares, sedes } from '#lib/server/db/schema/index.ts';
import { eq } from 'drizzle-orm';
import { listarFacturas } from './facturas-listado.server';
import {
	domicilioDelPuntoVenta,
	elegirPuntoVenta,
	puntosDeVenta,
	sugerirPuntoVenta
} from './puntos-venta.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

const crearSede = async (tx: Tx, nombre: string, punto_venta: number | null, extra = {}) =>
	(
		await tx
			.insert(sedes)
			.values({ nombre, punto_venta, ...extra })
			.returning()
	)[0];

const rechazo = (texto: RegExp) =>
	expect.objectContaining({
		status: 400,
		body: expect.objectContaining({ message: expect.stringMatching(texto) })
	});
const alElegir = (...datos: Parameters<typeof elegirPuntoVenta>) => {
	try {
		return elegirPuntoVenta(...datos);
	} catch (causa) {
		return causa;
	}
};

describe('puntos de venta por sede', () => {
	it('sin sedes usa el de la empresa, y con sedes el de cada una activa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			expect(await puntosDeVenta(tx, null)).toEqual([]);
			await crearSede(tx, 'Depósito', null);
			await comoEmpresa(tx, ajena, empresa, () => crearSede(tx, 'Ajena', 9));
			const unico = await puntosDeVenta(tx, 3);
			expect(unico).toEqual([{ numero: 3, sede_id: null, sede: null }]);
			expect(elegirPuntoVenta(unico)).toBe(3);

			await crearSede(tx, 'Venado', 5);
			await crearSede(tx, 'Córdoba', 6);
			await crearSede(tx, 'Tucumán', 7, { activo: false });
			const puntos = await puntosDeVenta(tx, 3);
			expect(puntos.map(({ numero, sede }) => [numero, sede])).toEqual([
				[6, 'Córdoba'],
				[5, 'Venado']
			]);
			expect(elegirPuntoVenta(puntos, 5)).toBe(5);
			expect(alElegir(puntos)).toEqual(rechazo(/Elegí la sede/));
			for (const numero of [3, 7, 9]) {
				expect(alElegir(puntos, numero)).toEqual(rechazo(/no está habilitado/));
			}
			expect(alElegir([])).toEqual(rechazo(/Configurá/));
		}));

	it('sugiere el de la factura de origen, después el del cliente y después el del usuario', () =>
		conDb(async ({ tx, empresa }) => {
			const venado = await crearSede(tx, 'Venado', 5);
			const cordoba = await crearSede(tx, 'Córdoba', 6);
			const puntos = await puntosDeVenta(tx, null);
			const contacto_id = empresa.cliente.id;
			const empleado_id = empresa.empleado.id;
			const sugerir = (origen = {}) =>
				sugerirPuntoVenta(tx, puntos, { contacto_id, empleado_id, ...origen });
			expect(await sugerir()).toBeNull();

			await tx.update(empleados).set({ sede_id: cordoba.id }).where(eq(empleados.id, empleado_id));
			expect(await sugerir()).toBe(6);

			await tx
				.update(depositos)
				.set({ sede_id: venado.id })
				.where(eq(depositos.id, empresa.deposito.id));
			await tx
				.insert(lugares)
				.values({ contacto_id, deposito_id: empresa.deposito.id, nombre: 'Planta' });
			expect(await sugerir()).toBe(5);

			const [otro] = await tx
				.insert(depositos)
				.values({ codigo: 'CBA', nombre: 'Córdoba', sede_id: cordoba.id })
				.returning();
			await tx.insert(lugares).values({ contacto_id, deposito_id: otro.id, nombre: 'Oficina' });
			expect(await sugerir()).toBe(6);
			expect(await sugerir({ empleado_id: null })).toBeNull();

			const deVenado = await crearFacturaDePrueba(tx, contacto_id, { punto_venta: 5 });
			expect(await sugerir({ factura_id: deVenado.id })).toBe(5);
			const vieja = await crearFacturaDePrueba(tx, contacto_id, { punto_venta: 3 });
			expect(await sugerir({ factura_id: vieja.id })).toBe(6);
			expect(await sugerirPuntoVenta(tx, puntos.slice(0, 1), {})).toBe(6);
		}));

	it('el domicilio de la factura es el de la sede, y el listado filtra por sede', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			await crearSede(tx, 'Venado', 5, { direccion: 'Mitre 1, Venado Tuerto' });
			await comoEmpresa(tx, ajena, empresa, () => crearSede(tx, 'Ajena', 8, { direccion: 'Otra' }));
			expect(await domicilioDelPuntoVenta(tx, 5)).toBe('Mitre 1, Venado Tuerto');
			expect(await domicilioDelPuntoVenta(tx, 8)).toBeNull();

			const cliente = await crearClienteDePrueba(tx);
			const propia = await crearFacturaDePrueba(tx, cliente.id, { punto_venta: 5 });
			await crearFacturaDePrueba(tx, cliente.id, { punto_venta: 6 });
			const listar = async (puntos?: number[]) =>
				(await listarFacturas({ busqueda: '', clase: 'todas', pagina: 1, puntos })).data.map(
					(f) => f.id
				);
			expect(await listar([5])).toEqual([propia.id]);
			expect(await listar()).toHaveLength(2);
		}));
});
