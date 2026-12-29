<script lang="ts">
	import { trazoSuficiente, type Punto } from '../reparto/trazo';

	let {
		etiqueta,
		firmada = $bindable(false),
		obligatoria = false
	}: { etiqueta: string; firmada?: boolean; obligatoria?: boolean } = $props();

	const PROPORCION = 0.4;
	const GROSOR = 0.006;
	const ANCHO_IMAGEN = 800;
	const TINTA = '#111827';

	let lienzo: HTMLCanvasElement;
	let trazos: Punto[][] = [];
	let puntero: number | null = null;

	function dibujar(destino: HTMLCanvasElement) {
		const contexto = destino.getContext('2d');
		if (!contexto) return;
		const { width } = destino;
		contexto.clearRect(0, 0, width, destino.height);
		contexto.strokeStyle = TINTA;
		contexto.lineWidth = width * GROSOR;
		contexto.lineCap = 'round';
		contexto.lineJoin = 'round';
		for (const trazo of trazos) {
			contexto.beginPath();
			for (const [i, { x, y }] of trazo.entries()) {
				if (i) contexto.lineTo(x * width, y * width);
				else contexto.moveTo(x * width, y * width);
			}
			contexto.stroke();
		}
	}

	function ajustar(nodo: HTMLCanvasElement) {
		lienzo = nodo;
		const observador = new ResizeObserver(() => {
			const ancho = Math.round(nodo.clientWidth * devicePixelRatio);
			if (!ancho || ancho === nodo.width) return;
			nodo.width = ancho;
			nodo.height = Math.round(ancho * PROPORCION);
			dibujar(nodo);
		});
		observador.observe(nodo);
		return () => observador.disconnect();
	}

	function punto(evento: PointerEvent): Punto {
		const caja = lienzo.getBoundingClientRect();
		return {
			x: (evento.clientX - caja.left) / caja.width,
			y: (evento.clientY - caja.top) / caja.width
		};
	}

	function empezar(evento: PointerEvent) {
		if (puntero !== null) return;
		puntero = evento.pointerId;
		lienzo.setPointerCapture(evento.pointerId);
		trazos.push([punto(evento)]);
	}

	function seguir(evento: PointerEvent) {
		if (evento.pointerId !== puntero) return;
		trazos.at(-1)?.push(punto(evento));
		dibujar(lienzo);
	}

	function terminar(evento: PointerEvent) {
		if (evento.pointerId !== puntero) return;
		puntero = null;
		firmada = trazoSuficiente(trazos);
	}

	function borrar() {
		trazos = [];
		firmada = false;
		dibujar(lienzo);
	}

	export async function imagen() {
		if (!trazoSuficiente(trazos)) return null;
		const salida = document.createElement('canvas');
		salida.width = ANCHO_IMAGEN;
		salida.height = ANCHO_IMAGEN * PROPORCION;
		dibujar(salida);
		return new Promise<Blob | null>((listo) => salida.toBlob(listo, 'image/png'));
	}
</script>

<div>
	<div class="mb-1 flex min-h-8 items-center justify-between">
		<span class="text-sm font-medium text-fuerte">
			{etiqueta}{#if obligatoria}<span class="text-error"> *</span>{/if}
		</span>
		{#if firmada}
			<button type="button" class="btn btn-ghost btn-sm" onclick={borrar}>Borrar</button>
		{/if}
	</div>
	<div data-theme="light" class="rounded-box border border-base-300 bg-base-100">
		<canvas
			{@attach ajustar}
			class="block aspect-5/2 w-full cursor-crosshair touch-none"
			aria-label={etiqueta}
			onpointerdown={empezar}
			onpointermove={seguir}
			onpointerup={terminar}
			onpointercancel={terminar}
		></canvas>
	</div>
</div>
