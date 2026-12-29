<script lang="ts">
	import Icono from './Icono.svelte';

	let {
		pagina,
		paginas,
		contador = true,
		onCambio
	}: {
		pagina: number;
		paginas: number;
		contador?: boolean;
		onCambio: (pagina: number) => void;
	} = $props();
</script>

<div class="join">
	<button
		class="btn join-item btn-square btn-sm"
		aria-label="Página anterior"
		disabled={pagina <= 1}
		onclick={() => onCambio(pagina - 1)}
	>
		<Icono nombre="izquierda" />
	</button>
	{#if contador}
		<span class="btn pointer-events-none join-item font-normal btn-sm">{pagina} / {paginas}</span>
	{/if}
	<button
		class="btn join-item btn-square btn-sm"
		aria-label="Página siguiente"
		disabled={pagina >= paginas}
		onclick={() => onCambio(pagina + 1)}
	>
		<Icono nombre="derecha" />
	</button>
</div>
