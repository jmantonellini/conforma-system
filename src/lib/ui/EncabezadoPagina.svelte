<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import type { Pathname } from '$app/types';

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
				class="link text-sm text-base-content/60 link-hover"
				href={resolve(volver.href as Pathname as '/')}
			>
				← {volver.etiqueta}
			</a>
		{/if}
		<h1 class="text-2xl font-semibold tracking-tight">{titulo}</h1>
		{#if typeof descripcion === 'string'}
			<p class="text-sm text-base-content/60">{descripcion}</p>
		{:else if descripcion}
			<p class="text-sm text-base-content/60">{@render descripcion()}</p>
		{/if}
	</div>
	{#if acciones}
		<div class="flex flex-wrap items-center gap-2">{@render acciones()}</div>
	{/if}
</header>
