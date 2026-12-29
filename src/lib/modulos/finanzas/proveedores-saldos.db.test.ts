import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '#lib/server/db/index.ts';
import { crearProveedorDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, conDb } from '#lib/server/db/prueba-datos.ts';
import {
	comprobantes_compra,
	orden_pago_imputaciones,
	ordenes_pago
} from '#lib/server/db/schema/index.ts';
import { listarComprobantes, proveedoresConSaldo } from './compras-listado.server';
import { anticiposPorProveedor, deudasPorProveedor } from './compras.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

let numero = 0;
const AYER = new Date('2020-01-10T12:00:00Z');
const FUTURO = new Date('2099-01-10T12:00:00Z');

async function comprobante(
	tx: Tx,
	proveedor_id: number,
	valores: Partial<typeof comprobantes_compra.$inferInsert> = {}
) {
	const [fila] = await tx
		.insert(comprobantes_compra)
		.values({
			proveedor_id,
			tipo: 'FA',
			punto_venta: 1,
			numero: ++numero,
			fecha: AYER,
			total: 1000,
			...valores
		})
		.returning();
	return fila;
}

async function pagar(
	tx: Tx,
	proveedor_id: number,
	total: number,
	imputaciones: [number, number][] = [],
	valores: Partial<typeof ordenes_pago.$inferInsert> = {}
) {
	const [orden] = await tx
		.insert(ordenes_pago)
		.values({ proveedor_id, numero: ++numero, fecha: AYER, total, ...valores })
		.returning();
	if (imputaciones.length) {
		await tx.insert(orden_pago_imputaciones).values(
			imputaciones.map(([comprobante_id, importe]) => ({
				orden_pago_id: orden.id,
				comprobante_id,
				importe
			}))
		);
	}
	return orden;
}

const deudas = async (tx: Tx) =>
	(await deudasPorProveedor(tx))
		.map((d) => ({
			...d,
			proximo_vencimiento: d.proximo_vencimiento && new Date(d.proximo_vencimiento).toISOString()
		}))
		.sort((a, b) => a.proveedor_id - b.proveedor_id || a.moneda.localeCompare(b.moneda));

const anticipos = async (tx: Tx, proveedorId?: number) =>
	(await anticiposPorProveedor(tx, proveedorId)).sort(
		(a, b) => a.proveedor_id - b.proveedor_id || a.moneda.localeCompare(b.moneda)
	);

describe('deudas con proveedores', () => {
	it('descuenta pagos parciales, pagado previo y notas de crédito, sin anulados', () =>
		conDb(async ({ tx }) => {
			const uno = (await crearProveedorDePrueba(tx)).id;
			const dos = (await crearProveedorDePrueba(tx)).id;
			const vencida = await comprobante(tx, uno, {
				pagado_previo: 100.1,
				fecha_vencimiento: AYER
			});
			const futura = await comprobante(tx, uno, { total: 500.55, fecha_vencimiento: FUTURO });
			await comprobante(tx, uno, { tipo: 'NCA', total: 200, fecha_vencimiento: AYER });
			const paga = await comprobante(tx, uno, { total: 300 });
			await comprobante(tx, uno, { anulado: true });
			await comprobante(tx, uno, { total: 50, moneda: 'USD' });
			await comprobante(tx, dos, { total: 10, pagado_previo: 9.995 });
			await pagar(tx, uno, 250.2, [
				[vencida.id, 200.2],
				[futura.id, 50]
			]);
			await pagar(tx, uno, 300, [
				[vencida.id, 100],
				[paga.id, 200]
			]);
			await pagar(tx, uno, 100, [[paga.id, 100]]);
			await pagar(tx, uno, 400, [[vencida.id, 400]], { anulado: true });
			expect(await deudas(tx)).toEqual([
				{
					proveedor_id: uno,
					moneda: 'ARS',
					comprobantes: 3,
					saldo: 850.25,
					vencido: 599.7,
					proximo_vencimiento: AYER.toISOString()
				},
				{
					proveedor_id: uno,
					moneda: 'USD',
					comprobantes: 1,
					saldo: 50,
					vencido: 0,
					proximo_vencimiento: null
				}
			]);
		}));

	it('no mezcla empresas', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			await comoEmpresa(tx, ajena, empresa, async () => {
				const proveedor = (await crearProveedorDePrueba(tx)).id;
				await comprobante(tx, proveedor);
				await pagar(tx, proveedor, 100);
			});
			expect(await deudas(tx)).toEqual([]);
			expect(await anticipos(tx)).toEqual([]);
		}));
});

describe('anticipos a proveedores', () => {
	it('es lo pagado sin imputar, las notas de crédito restan y los anulados no cuentan', () =>
		conDb(async ({ tx }) => {
			const uno = (await crearProveedorDePrueba(tx)).id;
			const dos = (await crearProveedorDePrueba(tx)).id;
			const factura = await comprobante(tx, uno);
			const nota = await comprobante(tx, uno, { tipo: 'NCA', total: 200 });
			const anulada = await comprobante(tx, uno, { anulado: true });
			await pagar(tx, uno, 900.5, [
				[factura.id, 600.25],
				[nota.id, 200]
			]);
			await pagar(tx, uno, 100, [[anulada.id, 40]]);
			await pagar(tx, uno, 300, [[factura.id, 300]]);
			await pagar(tx, uno, 5000, [], { anulado: true });
			await pagar(tx, uno, 70, [], { moneda: 'USD' });
			await pagar(tx, dos, 80);
			const delUno = [
				{ proveedor_id: uno, moneda: 'ARS', saldo: 560.25 },
				{ proveedor_id: uno, moneda: 'USD', saldo: 70 }
			];
			expect(await anticipos(tx)).toEqual([
				...delUno,
				{ proveedor_id: dos, moneda: 'ARS', saldo: 80 }
			]);
			expect(await anticipos(tx, uno)).toEqual(delUno);
		}));
});

describe('listado de comprobantes de compra', () => {
	const filtros = { busqueda: '', estado: 'todos', direction: 'asc', pagina: 1 } as const;

	it('calcula saldos, filtra, ordena y totaliza sin mezclar empresas', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			await comoEmpresa(tx, ajena, empresa, async () => {
				await comprobante(tx, (await crearProveedorDePrueba(tx)).id);
			});
			const uno = (await crearProveedorDePrueba(tx)).id;
			const dos = (await crearProveedorDePrueba(tx)).id;
			const enTresDias = new Date(Date.now() + 3 * 86_400_000);
			const vencida = await comprobante(tx, uno, { pagado_previo: 100, fecha_vencimiento: AYER });
			const proxima = await comprobante(tx, dos, { total: 500, fecha_vencimiento: enTresDias });
			const nota = await comprobante(tx, uno, { tipo: 'NCA', total: 200, fecha_vencimiento: AYER });
			const paga = await comprobante(tx, uno, { total: 300 });
			const anulada = await comprobante(tx, dos, { total: 70, anulado: true });
			const dolares = await comprobante(tx, dos, { total: 50, moneda: 'USD' });
			await pagar(tx, uno, 500.25, [
				[vencida.id, 200.25],
				[paga.id, 300]
			]);
			await pagar(tx, dos, 400, [[proxima.id, 400]], { anulado: true });
			const listar = async (extra: Partial<Parameters<typeof listarComprobantes>[0]> = {}) => {
				const resultado = await listarComprobantes({ ...filtros, ...extra });
				expect(resultado.total).toBe(resultado.data.length);
				expect(resultado.totales).toEqual({ pendiente: 999.75, vencido: 699.75, proximos: 500 });
				return resultado.data.map((c) => [c.id, c.saldo]);
			};
			const todos = [
				[dolares.id, 50],
				[anulada.id, 70],
				[paga.id, 0],
				[nota.id, 200],
				[proxima.id, 500],
				[vencida.id, 699.75]
			];
			expect(await listar()).toEqual(todos);
			expect(await listar({ sort: 'saldo' })).toEqual(todos.toSorted((a, b) => a[1] - b[1]));
			expect(await listar({ estado: 'pendientes' })).toEqual([
				todos[0],
				todos[3],
				todos[4],
				todos[5]
			]);
			expect(await listar({ estado: 'vencidos' })).toEqual([todos[3], todos[5]]);
			expect(await listar({ estado: 'pendientes', monedas: ['USD'] })).toEqual([todos[0]]);
			const pagina = await listarComprobantes({ ...filtros, pagina: 2 });
			expect([pagina.data, pagina.total, pagina.paginas]).toEqual([[], 6, 1]);
		}));

	it('el selector pone primero al elegido y a los que tienen deuda en pesos', () =>
		conDb(async ({ tx }) => {
			const [sin, conDeuda, soloDolares] = [
				(await crearProveedorDePrueba(tx)).id,
				(await crearProveedorDePrueba(tx)).id,
				(await crearProveedorDePrueba(tx)).id
			];
			const factura = await comprobante(tx, conDeuda);
			await comprobante(tx, conDeuda, { tipo: 'NCA', total: 100 });
			await comprobante(tx, soloDolares, { moneda: 'USD' });
			await pagar(tx, conDeuda, 250.5, [[factura.id, 250.5]]);
			const saldos = async (incluir?: number) =>
				(await proveedoresConSaldo('', incluir)).map((p) => [p.id, p.saldo]);
			expect(await saldos()).toEqual([
				[conDeuda, 649.5],
				[sin, 0],
				[soloDolares, 0]
			]);
			expect((await saldos(soloDolares))[0]).toEqual([soloDolares, 0]);
		}));
});
