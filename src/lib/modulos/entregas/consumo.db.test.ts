import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { hoyLocal, mesDe } from '#lib/modulos/reportes/periodos.ts';
import { generarReporte } from '#lib/modulos/reportes/reportes.server.ts';
import type { Tx } from '#lib/server/db/index.ts';
import { comoEmpresa, conDb } from '#lib/server/db/prueba-datos.ts';
import { crearInsumoDePrueba, type EmpresaDePrueba } from '#lib/server/db/prueba.ts';
import {
	insumo_presentaciones,
	insumos,
	lugares,
	notificaciones,
	orden_entrega_lineas,
	ordenes_entrega
} from '#lib/server/db/schema/index.ts';
import { registrarMovimientoInsumoTx } from '#lib/modulos/insumos/inventario.server.ts';
import { anularOrdenTx, cargarOrdenTx, entregarOrdenTx, prepararOrdenTx } from './circuito.server';
import { opcionesConsumo } from './consumo.server';
import { guardarOrdenEntregaTx, lineasDeOrdenTx } from './ordenes.server';
import { topeConPedido, topesDeLugares } from './tope.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

const MES = mesDe(hoyLocal());
const actorDe = ({ usuario, empleado }: EmpresaDePrueba) => ({
	acceso: { usuarioId: usuario.id, todos: true },
	empleadoId: empleado.id
});

const crearLugar = async (
	tx: Tx,
	{ cliente, deposito }: EmpresaDePrueba,
	nombre: string,
	tope_mensual: number | null = null
) =>
	(
		await tx
			.insert(lugares)
			.values({ nombre, contacto_id: cliente.id, deposito_id: deposito.id, tope_mensual })
			.returning()
	)[0];

async function crearInsumo(tx: Tx, empresa: EmpresaDePrueba, nombre: string, costo: number) {
	const insumo = await crearInsumoDePrueba(tx, { nombre, costo_unitario: costo });
	await registrarMovimientoInsumoTx(tx, {
		insumo_id: insumo.id,
		tipo: 'ingreso',
		cantidad: 100,
		empleado_id: empresa.empleado.id,
		usuario_id: empresa.usuario.id,
		motivo: 'Prueba'
	});
	return insumo;
}

type Pedido = { insumo_id: number; presentacion_id?: number; cantidad: number };

const pedir = (tx: Tx, empresa: EmpresaDePrueba, lugar_id: number, lineas: Pedido[]) =>
	guardarOrdenEntregaTx(
		tx,
		{ lugar_id, orden_compra_cliente: '', notas: '', lineas },
		actorDe(empresa).acceso
	);

async function entregar(
	tx: Tx,
	empresa: EmpresaDePrueba,
	lugar_id: number,
	lineas: Pedido[],
	entregadas = lineas.map((linea) => linea.cantidad)
) {
	const actor = actorDe(empresa);
	const id = await pedir(tx, empresa, lugar_id, lineas);
	const guardadas = await lineasDeOrdenTx(tx, id);
	const cantidades = (valores: number[]) =>
		guardadas.map((linea, i) => ({ linea_id: linea.id, cantidad: valores[i] }));
	await prepararOrdenTx(
		tx,
		{ id, lineas: cantidades(lineas.map((linea) => linea.cantidad)) },
		actor
	);
	await cargarOrdenTx(tx, id, actor);
	await entregarOrdenTx(
		tx,
		{
			id,
			clave: crypto.randomUUID(),
			usuario_id: empresa.usuario.id,
			entregada_at: new Date(),
			recibio: 'Eva',
			lineas: cantidades(entregadas)
		},
		actor
	);
	return id;
}

const reporte = async (
	filtros: Parameters<typeof generarReporte>[4] = {},
	importes = true,
	rango = MES
) => {
	const { indicadores, series, tablas } = await generarReporte(
		'entregas',
		rango,
		importes,
		'mes',
		filtros
	);
	return {
		indicador: (etiqueta: string) => indicadores.find((i) => i.etiqueta === etiqueta)?.valor,
		tabla: (titulo: string) => tablas.find((t) => t.titulo.startsWith(titulo))?.filas,
		series,
		tablas,
		indicadores
	};
};

describe('reporte de consumo por lugar', () => {
	it('suma lo entregado en unidad base, por cliente, lugar e insumo', () =>
		conDb(async ({ tx, empresa }) => {
			const papel = await crearInsumo(tx, empresa, 'Papel', 2);
			const jabon = await crearInsumo(tx, empresa, 'Jabón', 5);
			const [caja] = await tx
				.insert(insumo_presentaciones)
				.values({ insumo_id: papel.id, nombre: 'Caja', factor: 10 })
				.returning();
			const centro = await crearLugar(tx, empresa, 'Centro');
			const norte = await crearLugar(tx, empresa, 'Norte');
			await entregar(tx, empresa, centro.id, [
				{ insumo_id: papel.id, presentacion_id: caja.id, cantidad: 2 },
				{ insumo_id: jabon.id, cantidad: 3 }
			]);
			await entregar(tx, empresa, norte.id, [{ insumo_id: papel.id, cantidad: 4 }], [1]);
			await pedir(tx, empresa, norte.id, [{ insumo_id: papel.id, cantidad: 50 }]);

			const { indicador, tabla, series } = await reporte();
			expect(indicador('Costo entregado')).toBe(57);
			expect(indicador('Entregas')).toBe(2);
			expect(indicador('Lugares abastecidos')).toBe(2);
			expect(tabla('Consumo por cliente')).toMatchObject([
				{ cliente: 'Banco', lugares: 2, entregas: 2, costo: 57 }
			]);
			expect(tabla('Consumo por lugar')).toMatchObject([
				{ lugar: 'Centro', costo: 55 },
				{ lugar: 'Norte', costo: 2 }
			]);
			expect(tabla('Consumo por insumo')).toMatchObject([
				{ insumo: 'Papel', lugares: 2, cantidad: 21, costo: 42 },
				{ insumo: 'Jabón', lugares: 1, cantidad: 3, costo: 15 }
			]);
			expect(tabla('Detalle')).toHaveLength(3);
			expect(series[0].puntos.reduce((total, punto) => total + punto.valor, 0)).toBe(57);
		}));

	it('filtra por lugar e insumo y no muestra costos sin permiso', () =>
		conDb(async ({ tx, empresa }) => {
			const papel = await crearInsumo(tx, empresa, 'Papel', 2);
			const jabon = await crearInsumo(tx, empresa, 'Jabón', 5);
			const centro = await crearLugar(tx, empresa, 'Centro', 10);
			const norte = await crearLugar(tx, empresa, 'Norte');
			for (const lugar of [centro, norte]) {
				await entregar(tx, empresa, lugar.id, [
					{ insumo_id: papel.id, cantidad: 1 },
					{ insumo_id: jabon.id, cantidad: 1 }
				]);
			}
			const filtrado = await reporte({ lugares: [centro.id], insumos: [papel.id] });
			expect(filtrado.indicador('Costo entregado')).toBe(2);
			expect(filtrado.tabla('Detalle')).toMatchObject([{ lugar: 'Centro', insumo: 'Papel' }]);

			const sinImportes = await reporte({}, false);
			expect(sinImportes.tabla('Tope de')).toEqual([
				{ lugar: 'Centro', cliente: 'Banco', uso: 0.7 }
			]);
			expect(sinImportes.indicadores.some((i) => i.formato === 'moneda')).toBe(false);
			for (const { filas, columnas } of sinImportes.tablas) {
				expect(columnas.some((columna) => columna.formato === 'moneda')).toBe(false);
				for (const fila of filas) {
					expect(Object.keys(fila)).toEqual(columnas.map((columna) => columna.clave));
				}
			}
		}));

	it('un aumento de costo no cambia lo ya entregado', () =>
		conDb(async ({ tx, empresa }) => {
			const papel = await crearInsumo(tx, empresa, 'Papel', 2);
			const centro = await crearLugar(tx, empresa, 'Centro');
			await entregar(tx, empresa, centro.id, [{ insumo_id: papel.id, cantidad: 10 }]);
			await tx.update(insumos).set({ costo_unitario: 9 }).where(eq(insumos.id, papel.id));
			expect((await reporte()).indicador('Costo entregado')).toBe(20);

			await tx.update(orden_entrega_lineas).set({ costo_unitario: null });
			expect((await reporte()).indicador('Costo entregado')).toBe(90);
		}));

	it('lo que vuelve de una entrega no cuenta como consumo ni como ingreso de insumos', () =>
		conDb(async ({ tx, empresa }) => {
			const papel = await crearInsumo(tx, empresa, 'Papel', 2);
			const centro = await crearLugar(tx, empresa, 'Centro');
			await entregar(tx, empresa, centro.id, [{ insumo_id: papel.id, cantidad: 10 }], [6]);
			const anulada = await entregar(tx, empresa, centro.id, [
				{ insumo_id: papel.id, cantidad: 5 }
			]);
			await anularOrdenTx(
				tx,
				{ id: anulada, motivo: '' },
				{ ...actorDe(empresa), puedeAnularEntregadas: true }
			);
			const { indicadores, tablas } = await generarReporte('insumos', MES, true, 'mes');
			const valor = (etiqueta: string) => indicadores.find((i) => i.etiqueta === etiqueta)?.valor;
			expect(valor('Consumo valorizado')).toBe(12);
			expect(valor('Ingresos valorizados')).toBe(200);
			expect(tablas[0].filas).toMatchObject([{ insumo: 'Papel', cantidad: 6, valor: 12 }]);
			expect((await reporte()).indicador('Costo entregado')).toBe(12);
		}));

	it('no mezcla otra empresa', () =>
		conDb(async ({ tx, empresa, ajena }) => {
			const lugar = await comoEmpresa(tx, ajena, empresa, async () => {
				const papel = await crearInsumo(tx, ajena, 'Papel ajeno', 2);
				const propio = await crearLugar(tx, ajena, 'Ajeno', 1);
				await entregar(tx, ajena, propio.id, [{ insumo_id: papel.id, cantidad: 10 }]);
				return propio;
			});
			const { indicador, tabla } = await reporte({ lugares: [lugar.id] });
			expect(indicador('Entregas')).toBe(0);
			expect(tabla('Tope de')).toBeUndefined();
			expect(await opcionesConsumo()).toEqual({ clientes: [], lugares: [], insumos: [] });
			expect(
				await topeConPedido({ lugar_id: lugar.id, lineas: [] }, actorDe(empresa).acceso)
			).toBeNull();
		}));
});

describe('tope mensual', () => {
	it('suma lo entregado en el mes, lo que está en curso y lo que se pide', () =>
		conDb(async ({ tx, empresa }) => {
			const papel = await crearInsumo(tx, empresa, 'Papel', 2);
			const centro = await crearLugar(tx, empresa, 'Centro', 100);
			const linea = (cantidad: number) => [{ insumo_id: papel.id, cantidad }];
			await entregar(tx, empresa, centro.id, linea(10), [5]);
			const vieja = await entregar(tx, empresa, centro.id, linea(10));
			await tx
				.update(ordenes_entrega)
				.set({ entregada_at: new Date('2020-01-15T12:00:00Z') })
				.where(eq(ordenes_entrega.id, vieja));
			const abierta = await pedir(tx, empresa, centro.id, linea(20));
			expect((await topesDeLugares([centro.id])).get(centro.id)).toEqual({
				tope: 100,
				entregado: 10,
				en_curso: 40
			});
			expect(
				(await topesDeLugares([centro.id], { mes: mesDe('2020-01-15') })).get(centro.id)
			).toMatchObject({ entregado: 20, en_curso: 0 });

			const { acceso } = actorDe(empresa);
			const editando = { lugar_id: centro.id, orden_id: abierta, lineas: linea(30) };
			expect(await topeConPedido(editando, acceso)).toMatchObject({ entregado: 10, en_curso: 60 });
			expect(await topeConPedido(editando, { ...acceso, todos: false })).toBeNull();
		}));

	it('una orden que se pasa del tope se guarda y avisa', () =>
		conDb(async ({ tx, empresa }) => {
			const papel = await crearInsumo(tx, empresa, 'Papel', 2);
			const centro = await crearLugar(tx, empresa, 'Centro', 100);
			const mensajes = async (orden: number) =>
				(
					await tx
						.select({ mensaje: notificaciones.mensaje })
						.from(notificaciones)
						.where(eq(notificaciones.link, `/entregas/${orden}`))
				).map((aviso) => aviso.mensaje);
			const dentro = await pedir(tx, empresa, centro.id, [{ insumo_id: papel.id, cantidad: 45 }]);
			const pasada = await pedir(tx, empresa, centro.id, [{ insumo_id: papel.id, cantidad: 10 }]);
			expect(await mensajes(dentro)).toEqual((await mensajes(dentro)).map(() => 'Centro · Banco'));
			expect(pasada).toBeGreaterThan(dentro);
			for (const mensaje of await mensajes(pasada)) {
				expect(mensaje).toContain('Llega al 110% del tope mensual');
			}
		}));

	it('un lugar sin tope no avisa', () =>
		conDb(async ({ tx, empresa }) => {
			const centro = await crearLugar(tx, empresa, 'Centro');
			expect((await topesDeLugares([centro.id])).size).toBe(0);
		}));
});
