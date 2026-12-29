import { afterEach, expect, it } from 'vitest';
import { almacenReparto } from './almacen';
import { crearEntrega } from './envio';

afterEach(async () => {
	await almacenReparto.olvidarDatos();
	for (const { clave } of await almacenReparto.pendientes()) {
		await almacenReparto.quitarPendiente(clave);
	}
});

const carga = (texto: string) => ({
	recibio: texto,
	lineas: [],
	firma: new Blob([texto], { type: 'image/png' }),
	firma_entrega: null,
	fotos: []
});
const orden = { id: 1, codigo: 'OE-00001', lugar: 'Centro' };

it('guarda las entregas con su firma en el orden en que se hicieron', async () => {
	const segunda = { ...crearEntrega(1, orden, carga('b')), entregada_at: '2026-01-02T00:00:00Z' };
	const primera = { ...crearEntrega(1, orden, carga('a')), entregada_at: '2026-01-01T00:00:00Z' };
	await almacenReparto.guardarPendiente(segunda);
	await almacenReparto.guardarPendiente(primera);
	const pendientes = await almacenReparto.pendientes();
	expect(pendientes.map((entrega) => entrega.recibio)).toEqual(['a', 'b']);
	expect(await pendientes[0].firma?.text()).toBe('a');
});

it('al salir se olvidan las órdenes pero no las entregas sin enviar', async () => {
	await almacenReparto.guardarDatos({
		usuario: { id: 1, nombre: 'Sofía' },
		empresa: { razon_social: 'Prueba', color: null },
		ordenes: [],
		actualizado: 1
	});
	await almacenReparto.guardarPendiente(crearEntrega(1, orden, carga('a')));
	expect((await almacenReparto.leerDatos())?.usuario.nombre).toBe('Sofía');
	await almacenReparto.olvidarDatos();
	expect(await almacenReparto.leerDatos()).toBeUndefined();
	expect(await almacenReparto.pendientes()).toHaveLength(1);
});
