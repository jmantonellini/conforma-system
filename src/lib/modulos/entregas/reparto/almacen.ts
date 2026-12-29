import type { AlmacenReparto } from './envio';
import type { EntregaPendiente, RepartoGuardado } from './tipos';

const BASE = 'reparto';
const VERSION = 1;
const DATOS = 'datos';
const PENDIENTES = 'pendientes';
const ACTUAL = 'actual';

function abrir() {
	return new Promise<IDBDatabase>((listo, fallo) => {
		const pedido = indexedDB.open(BASE, VERSION);
		pedido.onupgradeneeded = () => {
			pedido.result.createObjectStore(DATOS);
			pedido.result.createObjectStore(PENDIENTES, { keyPath: 'clave' });
		};
		pedido.onsuccess = () => {
			pedido.result.onversionchange = () => pedido.result.close();
			listo(pedido.result);
		};
		pedido.onerror = () => fallo(pedido.error);
	});
}

async function operar<T>(
	almacen: string,
	modo: IDBTransactionMode,
	accion: (almacen: IDBObjectStore) => IDBRequest
) {
	const base = await abrir();
	try {
		return await new Promise<T>((listo, fallo) => {
			const transaccion = base.transaction(almacen, modo);
			const pedido = accion(transaccion.objectStore(almacen));
			transaccion.oncomplete = () => listo(pedido.result as T);
			transaccion.onerror = () => fallo(transaccion.error);
			transaccion.onabort = () => fallo(transaccion.error);
		});
	} finally {
		base.close();
	}
}

export const almacenReparto: AlmacenReparto = {
	leerDatos: () => operar<RepartoGuardado | undefined>(DATOS, 'readonly', (a) => a.get(ACTUAL)),
	guardarDatos: (datos) => operar(DATOS, 'readwrite', (a) => a.put(datos, ACTUAL)),
	olvidarDatos: () => operar(DATOS, 'readwrite', (a) => a.delete(ACTUAL)),
	pendientes: async () =>
		(await operar<EntregaPendiente[]>(PENDIENTES, 'readonly', (a) => a.getAll())).sort((a, b) =>
			a.entregada_at.localeCompare(b.entregada_at)
		),
	guardarPendiente: (entrega) => operar(PENDIENTES, 'readwrite', (a) => a.put(entrega)),
	quitarPendiente: (clave) => operar(PENDIENTES, 'readwrite', (a) => a.delete(clave))
};
