import { almacenReparto } from './almacen';
import { crearEntrega, sincronizar, type Espera } from './envio';
import type { CargaEntrega, EntregaPendiente, OrdenReparto, RepartoGuardado } from './tipos';

const CADA = 60_000;

export class Reparto {
	datos = $state.raw<RepartoGuardado | null>(null);
	pendientes = $state.raw<EntregaPendiente[]>([]);
	espera = $state<Espera | null>(null);
	sincronizando = $state(false);
	listo = $state(false);
	#repetir = false;

	ordenes = $derived.by(() => {
		const cargadas = this.pendientes.map((entrega) => entrega.orden_id);
		return this.datos?.ordenes.filter((orden) => !cargadas.includes(orden.id)) ?? [];
	});

	async #leer() {
		const [datos, pendientes] = await Promise.all([
			almacenReparto.leerDatos(),
			almacenReparto.pendientes()
		]);
		this.datos = datos ?? null;
		this.pendientes = pendientes;
	}

	async sincronizar() {
		if (this.sincronizando) {
			this.#repetir = true;
			return null;
		}
		this.sincronizando = true;
		try {
			const resultado = await (navigator.locks?.request('reparto', () =>
				sincronizar(almacenReparto)
			) ?? sincronizar(almacenReparto));
			this.espera = resultado.espera;
			await this.#leer();
			return resultado;
		} finally {
			this.sincronizando = false;
			if (this.#repetir) {
				this.#repetir = false;
				void this.sincronizar();
			}
		}
	}

	async entregar(orden: OrdenReparto, carga: CargaEntrega) {
		if (!this.datos) throw new Error('Todavía no se cargaron las órdenes');
		await almacenReparto.guardarPendiente(crearEntrega(this.datos.usuario.id, orden, carga));
		await this.#leer();
		void this.sincronizar();
	}

	async reintentar(entrega: EntregaPendiente) {
		await almacenReparto.guardarPendiente({ ...entrega, rechazo: null });
		await this.#leer();
		void this.sincronizar();
	}

	async descartar(entrega: EntregaPendiente) {
		await almacenReparto.quitarPendiente(entrega.clave);
		await this.#leer();
		void this.sincronizar();
	}

	iniciar() {
		const seguir = () => {
			if (document.visibilityState === 'visible') void this.sincronizar();
		};
		void navigator.storage?.persist?.();
		void this.#leer()
			.finally(() => (this.listo = true))
			.then(seguir);
		window.addEventListener('online', seguir);
		document.addEventListener('visibilitychange', seguir);
		const reloj = setInterval(seguir, CADA);
		return () => {
			window.removeEventListener('online', seguir);
			document.removeEventListener('visibilitychange', seguir);
			clearInterval(reloj);
		};
	}
}
