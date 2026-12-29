<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import { FormTexto, Icono } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { achicarImagen } from '#lib/utils/imagenes.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import type { CargaEntrega, LineaReparto } from '../reparto/tipos';
	import { FOTOS_POR_ENTREGA } from '../tipos';
	import Firma from './Firma.svelte';

	let {
		id,
		lineas,
		exigeConstancia = false,
		completa = $bindable(false),
		alEntregar
	}: {
		id: string;
		lineas: LineaReparto[];
		exigeConstancia?: boolean;
		completa?: boolean;
		alEntregar: (carga: CargaEntrega) => unknown;
	} = $props();

	const FORMATOS = ['image/jpeg', 'image/png', 'image/webp'];
	const LADO_FOTO = 1600;
	const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });

	let recibio = $state('');
	let cambios = new SvelteMap<number, string>();
	let fotos = $state.raw<{ archivo: File; url: string }[]>([]);
	let firmada = $state(false);
	let firmaRecibe = $state<Firma>();
	let firmaEntrega = $state<Firma>();

	const visibles = $derived(lineas.filter((linea) => linea.preparada > 0));
	const textoDe = (linea: LineaReparto) => cambios.get(linea.id) ?? String(linea.preparada);
	const cantidadDe = (linea: LineaReparto) => parsearNumeroDecimal(textoDe(linea)) ?? 0;
	const excedida = (linea: LineaReparto) => cantidadDe(linea) > linea.preparada;
	const conConstancia = $derived(!exigeConstancia || firmada || fotos.length > 0);

	$effect(() => {
		completa =
			Boolean(recibio.trim()) &&
			conConstancia &&
			!visibles.some(excedida) &&
			visibles.some((linea) => cantidadDe(linea) > 0);
	});

	const liberar = () => () => {
		for (const foto of fotos) URL.revokeObjectURL(foto.url);
	};

	async function agregarFotos(entrada: HTMLInputElement) {
		const elegidas = [...(entrada.files ?? [])].slice(0, FOTOS_POR_ENTREGA - fotos.length);
		entrada.value = '';
		for (const elegida of elegidas) {
			const archivo = await achicarImagen(elegida, LADO_FOTO);
			if (!FORMATOS.includes(archivo.type)) {
				toast.error('No se pudo leer la foto. Probá sacarla de nuevo.');
				continue;
			}
			fotos = [...fotos, { archivo, url: URL.createObjectURL(archivo) }];
		}
	}

	function quitarFoto(url: string) {
		URL.revokeObjectURL(url);
		fotos = fotos.filter((foto) => foto.url !== url);
	}

	async function enviar(evento: SubmitEvent) {
		evento.preventDefault();
		if (!completa) return;
		const [firma, firma_entrega] = await Promise.all([
			firmaRecibe?.imagen() ?? null,
			firmaEntrega?.imagen() ?? null
		]);
		await alEntregar({
			recibio: recibio.trim(),
			lineas: lineas.map((linea) => ({ linea_id: linea.id, cantidad: cantidadDe(linea) })),
			firma,
			firma_entrega,
			fotos: fotos.map((foto) => foto.archivo)
		});
	}
</script>

<form {id} class="flex flex-col gap-bloque" onsubmit={enviar} {@attach liberar}>
	<ul class="divide-y divide-base-300">
		{#each visibles as linea (linea.id)}
			<li class="flex items-center gap-grupo py-celda">
				<div class="min-w-0 flex-1">
					<p>{linea.nombre}</p>
					<p class={['text-xs', excedida(linea) ? 'text-error' : 'text-suave']}>
						Preparado: {formato.format(linea.preparada)}
						{linea.unidad}
					</p>
				</div>
				<input
					class={['numero input w-28', excedida(linea) && 'input-error']}
					aria-label={`Cantidad entregada de ${linea.nombre}`}
					inputmode="decimal"
					bind:value={() => textoDe(linea), (valor) => cambios.set(linea.id, valor)}
				/>
			</li>
		{/each}
	</ul>
	<FormTexto
		label="Recibió"
		id="entrega-recibio"
		maxlength={120}
		placeholder="Nombre y apellido"
		required
		bind:value={recibio}
	/>
	<div class="grid gap-bloque sm:grid-cols-2">
		<Firma
			etiqueta="Firma de quien recibe"
			obligatoria={exigeConstancia && !fotos.length}
			bind:this={firmaRecibe}
			bind:firmada
		/>
		<Firma etiqueta="Firma de quien entrega" bind:this={firmaEntrega} />
	</div>
	<div>
		<p class="mb-1 text-sm font-medium text-fuerte">Fotos</p>
		<div class="flex flex-wrap gap-grupo">
			{#each fotos as foto (foto.url)}
				<div class="relative">
					<img
						src={foto.url}
						alt="Foto de la entrega"
						class="size-24 rounded-box border border-base-300 object-cover"
					/>
					<button
						type="button"
						class="btn absolute top-1 right-1 btn-square btn-sm"
						aria-label="Quitar foto"
						onclick={() => quitarFoto(foto.url)}
					>
						<Icono nombre="cerrar" />
					</button>
				</div>
			{/each}
			{#if fotos.length < FOTOS_POR_ENTREGA}
				<label
					class="flex size-24 cursor-pointer flex-col items-center justify-center gap-junto rounded-box border border-dashed border-base-300 text-xs text-suave hover:border-primary"
				>
					<Icono nombre="camara" class="size-6" /> Sacar foto
					<input
						type="file"
						accept="image/*"
						capture="environment"
						class="sr-only"
						onchange={(evento) => void agregarFotos(evento.currentTarget)}
					/>
				</label>
			{/if}
		</div>
		{#if !conConstancia}
			<p class="mt-2 text-sm text-suave">
				Pedí la firma de quien recibe. Si no puede firmar, sacá una foto.
			</p>
		{/if}
	</div>
</form>
