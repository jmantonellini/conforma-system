<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		titulo,
		descripcion,
		acciones,
		children,
		sinRelleno = false,
		class: clase = ''
	}: {
		titulo?: string;
		descripcion?: string;
		acciones?: Snippet;
		children: Snippet;
		sinRelleno?: boolean;
		class?: string;
	} = $props();
</script>

<section class={['flex min-w-0 flex-col gap-bloque seccion', clase]}>
	{#if titulo || acciones}
		<header class="flex flex-wrap items-start justify-between gap-2">
			<div>
				{#if titulo}<h2 class="font-semibold">{titulo}</h2>{/if}
				{#if descripcion}<p class="text-sm text-suave">{descripcion}</p>{/if}
			</div>
			{#if acciones}
				<div class="flex flex-wrap items-center gap-grupo">{@render acciones()}</div>
			{/if}
		</header>
	{/if}
	{#if sinRelleno}
		<div class="-mx-seccion -mb-seccion">{@render children()}</div>
	{:else}
		{@render children()}
	{/if}
</section>
