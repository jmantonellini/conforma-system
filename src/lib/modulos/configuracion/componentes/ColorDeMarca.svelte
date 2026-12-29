<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { actualizarColorMarca } from '#lib/modulos/configuracion/configuracion.remote.ts';
	import { colorDominante, tonosDeMarca, variablesDeTono } from '#lib/utils/color-marca.ts';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';

	let { color, hayLogo }: { color: string | null; hayLogo: boolean } = $props();

	let elegido = $derived(color);
	const tonos = $derived(tonosDeMarca(elegido));
	const envio = new Envio();

	const temas = [
		{ tema: 'light', nombre: 'Claro', tono: 'claro' },
		{ tema: 'dark', nombre: 'Oscuro', tono: 'oscuro' }
	] as const;

	async function usarColorDelLogo() {
		const imagen = new Image();
		imagen.src = resolve('logo');
		await imagen.decode();
		const lienzo = new OffscreenCanvas(64, 64).getContext('2d')!;
		lienzo.drawImage(imagen, 0, 0, 64, 64);
		const dominante = colorDominante(lienzo.getImageData(0, 0, 64, 64).data);
		if (dominante) elegido = dominante;
		else toast.error('El logo no tiene un color que se pueda usar');
	}

	async function guardar(nuevo: string | null) {
		await envio.intentar({ error: () => 'No se pudo guardar el color' }, async () => {
			await actualizarColorMarca(nuevo);
			await refreshAll();
			elegido = nuevo;
			toast.success(nuevo ? 'Color guardado' : 'Color original restaurado');
		});
	}
</script>

<div class="card mt-4">
	<div class="card-body">
		<h2 class="card-title">Apariencia</h2>
		<p class="text-sm text-suave">
			Color de botones, enlaces y menú. El tono se ajusta solo para que siempre se lea.
		</p>
		<div class="flex flex-wrap items-center gap-barra">
			<label class="input w-44">
				<input
					type="color"
					class="size-5 cursor-pointer"
					value={elegido ?? '#2f4bb8'}
					oninput={(e) => (elegido = e.currentTarget.value)}
				/>
				<span>{elegido ?? 'Original'}</span>
			</label>
			{#if hayLogo}
				<button type="button" class="btn btn-ghost btn-sm" onclick={usarColorDelLogo}>
					Usar color del logo
				</button>
			{/if}
		</div>
		<div class="grid gap-barra sm:grid-cols-2">
			{#each temas as { tema, nombre, tono } (tema)}
				<div
					data-theme={tema}
					style={tonos ? variablesDeTono(tonos[tono]) : undefined}
					class="flex flex-wrap items-center gap-grupo rounded-box border border-base-300 bg-base-200 p-bloque"
				>
					<span class="w-full text-sm text-suave">{nombre}</span>
					<span class="btn btn-primary btn-sm">Guardar</span>
					<span class="link text-sm link-primary">Ver pedido</span>
					<span class="badge badge-soft badge-primary">Nuevo</span>
				</div>
			{/each}
		</div>
		<div class="flex flex-wrap justify-end gap-grupo">
			{#if color}
				<button
					type="button"
					class="btn btn-ghost btn-sm"
					disabled={envio.activo}
					onclick={() => guardar(null)}
				>
					Volver al original
				</button>
			{/if}
			<button
				type="button"
				class="btn btn-primary btn-sm"
				disabled={envio.activo || elegido === color}
				onclick={() => guardar(elegido)}
			>
				Guardar color
			</button>
		</div>
	</div>
</div>
