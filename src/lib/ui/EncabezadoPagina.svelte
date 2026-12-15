<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';

	let {
		titulo,
		descripcion,
		volver,
		acciones,
		fijo = false
	}: {
		titulo: string;
		descripcion?: string | Snippet;
		volver?: { href: string; etiqueta: string };
		acciones?: Snippet;
		fijo?: boolean;
	} = $props();
</script>

<header class={['flex flex-wrap items-end justify-between gap-3', fijo && 'encabezado-fijo']}>
	<div class="min-w-0">
		{#if volver}
			<a
				class="link text-sm text-suave link-hover"
				href={resolve(volver.href.slice(1) as Path as '')}
			>
				← {volver.etiqueta}
			</a>
		{/if}
		<h1 class="titulo-pagina">{titulo}</h1>
		{#if typeof descripcion === 'string'}
			<p class="text-sm text-suave">{descripcion}</p>
		{:else if descripcion}
			<p class="text-sm text-suave">{@render descripcion()}</p>
		{/if}
	</div>
	{#if acciones}
		<div class="flex flex-wrap items-center gap-grupo">{@render acciones()}</div>
	{/if}
</header>
