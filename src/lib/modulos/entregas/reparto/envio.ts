import type { CargaEntrega, DatosReparto, EntregaPendiente, RepartoGuardado } from './tipos';

export type Pedir = typeof fetch;
export type Espera = 'conexion' | 'sesion' | 'permiso';
export type ResultadoEnvio =
	{ tipo: 'enviada' } | { tipo: 'rechazada'; mensaje: string } | { tipo: 'espera'; motivo: Espera };

export type AlmacenReparto = {
	leerDatos(): Promise<RepartoGuardado | undefined>;
	guardarDatos(datos: RepartoGuardado): Promise<void>;
	olvidarDatos(): Promise<void>;
	pendientes(): Promise<EntregaPendiente[]>;
	guardarPendiente(entrega: EntregaPendiente): Promise<void>;
	quitarPendiente(clave: string): Promise<void>;
};

const REINTENTAR = new Set([402, 408, 425, 429]);
const ESPERA_DATOS = 15_000;
const ESPERA_ENVIO = 90_000;

export const crearEntrega = (
	usuarioId: number,
	orden: { id: number; codigo: string; lugar: string },
	carga: CargaEntrega
): EntregaPendiente => ({
	...carga,
	clave: crypto.randomUUID(),
	usuario_id: usuarioId,
	orden_id: orden.id,
	codigo: orden.codigo,
	lugar: orden.lugar,
	entregada_at: new Date().toISOString(),
	rechazo: null
});

export function cuerpoEntrega(entrega: EntregaPendiente) {
	const cuerpo = new FormData();
	const { clave, usuario_id, recibio, entregada_at, lineas } = entrega;
	cuerpo.set('datos', JSON.stringify({ clave, usuario_id, recibio, entregada_at, lineas }));
	if (entrega.firma) cuerpo.set('firma', entrega.firma, 'firma.png');
	if (entrega.firma_entrega) cuerpo.set('firma_entrega', entrega.firma_entrega, 'firma.png');
	for (const foto of entrega.fotos) cuerpo.append('fotos', foto, 'foto');
	return cuerpo;
}

export async function enviarEntrega(
	entrega: EntregaPendiente,
	pedir: Pedir = fetch
): Promise<ResultadoEnvio> {
	let respuesta: Response;
	try {
		respuesta = await pedir(`/entregas/${entrega.orden_id}/entrega`, {
			method: 'POST',
			body: cuerpoEntrega(entrega),
			headers: { Accept: 'application/json' },
			signal: AbortSignal.timeout(ESPERA_ENVIO)
		});
	} catch {
		return { tipo: 'espera', motivo: 'conexion' };
	}
	if (respuesta.ok) return { tipo: 'enviada' };
	if (respuesta.status === 401) return { tipo: 'espera', motivo: 'sesion' };
	if (respuesta.status >= 500 || REINTENTAR.has(respuesta.status)) {
		return { tipo: 'espera', motivo: 'conexion' };
	}
	const cuerpo = (await respuesta.json().catch(() => null)) as { message?: string } | null;
	return { tipo: 'rechazada', mensaje: cuerpo?.message || 'El sistema no aceptó la entrega' };
}

async function traerDatos(pedir: Pedir): Promise<DatosReparto | Espera> {
	try {
		const respuesta = await pedir('/reparto/datos', {
			headers: { Accept: 'application/json' },
			cache: 'no-store',
			signal: AbortSignal.timeout(ESPERA_DATOS)
		});
		if (respuesta.status === 401) return 'sesion';
		if (respuesta.status === 403) return 'permiso';
		return respuesta.ok ? ((await respuesta.json()) as DatosReparto) : 'conexion';
	} catch {
		return 'conexion';
	}
}

export async function sincronizar(
	almacen: AlmacenReparto,
	pedir: Pedir = fetch
): Promise<{ espera: Espera | null; enviadas: number; rechazadas: number }> {
	const cuenta = { enviadas: 0, rechazadas: 0 };
	let datos = await traerDatos(pedir);
	if (typeof datos === 'string') return { espera: datos, ...cuenta };

	const usuarioId = datos.usuario.id;
	const propias = (await almacen.pendientes()).filter(
		(entrega) => entrega.usuario_id === usuarioId && !entrega.rechazo
	);
	let espera: Espera | null = null;
	for (const entrega of propias) {
		const resultado = await enviarEntrega(entrega, pedir);
		if (resultado.tipo === 'espera') {
			espera = resultado.motivo;
			break;
		}
		if (resultado.tipo === 'enviada') {
			await almacen.quitarPendiente(entrega.clave);
			cuenta.enviadas++;
		} else {
			await almacen.guardarPendiente({ ...entrega, rechazo: resultado.mensaje });
			cuenta.rechazadas++;
		}
	}
	if (cuenta.enviadas + cuenta.rechazadas) {
		const nuevos = await traerDatos(pedir);
		if (typeof nuevos !== 'string') datos = nuevos;
	}
	await almacen.guardarDatos({ ...datos, actualizado: Date.now() });
	return { espera, ...cuenta };
}
