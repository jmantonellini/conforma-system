import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	crearEntrega,
	cuerpoEntrega,
	enviarEntrega,
	sincronizar,
	type AlmacenReparto,
	type Pedir
} from './envio';
import type { EntregaPendiente, RepartoGuardado } from './tipos';

const orden = { id: 7, codigo: 'OE-00007', lugar: 'Centro' };
const nueva = (usuario = 1) =>
	crearEntrega(usuario, orden, {
		recibio: 'Eva',
		lineas: [{ linea_id: 3, cantidad: 2 }],
		firma: new Blob(['firma'], { type: 'image/png' }),
		firma_entrega: null,
		fotos: [new Blob(['foto'], { type: 'image/jpeg' })]
	});

let guardadas: Map<string, EntregaPendiente>;
let datos: RepartoGuardado | undefined;
const almacen: AlmacenReparto = {
	leerDatos: async () => datos,
	guardarDatos: async (nuevos) => void (datos = nuevos),
	olvidarDatos: async () => void (datos = undefined),
	pendientes: async () => [...guardadas.values()],
	guardarPendiente: async (entrega) => void guardadas.set(entrega.clave, entrega),
	quitarPendiente: async (clave) => void guardadas.delete(clave)
};

const servidor = (entregar: () => Response | Promise<Response>, usuario = 1) =>
	vi.fn(async (ruta: string) =>
		ruta === '/reparto/datos'
			? Response.json({ usuario: { id: usuario, nombre: 'Sofía' }, empresa: {}, ordenes: [] })
			: entregar()
	);
const correr = (pedir: ReturnType<typeof servidor>) =>
	sincronizar(almacen, pedir as unknown as Pedir);
const enviados = (pedir: ReturnType<typeof servidor>) =>
	pedir.mock.calls.filter(([ruta]) => ruta === '/entregas/7/entrega').length;

beforeEach(() => {
	guardadas = new Map();
	datos = undefined;
});

const guardar = (...entregas: EntregaPendiente[]) =>
	entregas.forEach((entrega) => guardadas.set(entrega.clave, entrega));

describe('envío de entregas', () => {
	it('manda los datos con la firma y las fotos', () => {
		const entrega = nueva();
		const cuerpo = cuerpoEntrega(entrega);
		expect(JSON.parse(String(cuerpo.get('datos')))).toEqual({
			clave: entrega.clave,
			usuario_id: 1,
			recibio: 'Eva',
			entregada_at: entrega.entregada_at,
			lineas: [{ linea_id: 3, cantidad: 2 }]
		});
		expect([...cuerpo.keys()]).toEqual(['datos', 'firma', 'fotos']);
	});

	it.each([
		[401, { tipo: 'espera', motivo: 'sesion' }],
		[402, { tipo: 'espera', motivo: 'conexion' }],
		[429, { tipo: 'espera', motivo: 'conexion' }],
		[503, { tipo: 'espera', motivo: 'conexion' }],
		[409, { tipo: 'rechazada', mensaje: 'Ya no se puede' }]
	])('una respuesta %i no pierde la entrega', async (status, esperado) => {
		const pedir = async () => Response.json({ message: 'Ya no se puede' }, { status });
		expect(await enviarEntrega(nueva(), pedir as unknown as Pedir)).toEqual(esperado);
	});
});

describe('sincronizar', () => {
	it('vacía la cola y actualiza las órdenes', async () => {
		guardar(nueva(), nueva());
		const pedir = servidor(() => Response.json({}));
		expect(await correr(pedir)).toEqual({ espera: null, enviadas: 2, rechazadas: 0 });
		expect(guardadas.size).toBe(0);
		expect(datos?.usuario.nombre).toBe('Sofía');
	});

	it('sin señal conserva todo y no sigue probando', async () => {
		guardar(nueva(), nueva());
		const pedir = servidor(() => Promise.reject(new TypeError('Failed to fetch')));
		expect(await correr(pedir)).toMatchObject({ espera: 'conexion', enviadas: 0 });
		expect(enviados(pedir)).toBe(1);
		expect(guardadas.size).toBe(2);
	});

	it('sin conexión no pisa lo que ya estaba guardado', async () => {
		datos = { ordenes: [] } as unknown as RepartoGuardado;
		const previos = datos;
		const pedir = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
		expect(await sincronizar(almacen, pedir)).toMatchObject({ espera: 'conexion' });
		expect(datos).toBe(previos);
	});

	it('una rechazada queda con su motivo, no frena a las demás ni se reintenta sola', async () => {
		guardar(nueva(), nueva());
		let vez = 0;
		const pedir = servidor(() =>
			vez++ ? Response.json({}) : Response.json({ message: 'Anulada' }, { status: 409 })
		);
		expect(await correr(pedir)).toEqual({ espera: null, enviadas: 1, rechazadas: 1 });
		expect([...guardadas.values()].map((entrega) => entrega.rechazo)).toEqual(['Anulada']);
		await correr(pedir);
		expect(enviados(pedir)).toBe(2);
	});

	it('no manda lo que cargó otro usuario', async () => {
		guardar(nueva(2));
		const pedir = servidor(() => Response.json({}));
		await correr(pedir);
		expect(enviados(pedir)).toBe(0);
		expect(guardadas.size).toBe(1);
	});
});
