<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import type { Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';

	let {
		etiqueta,
		valor,
		tono,
		href,
		class: clase,
		children
	}: {
		etiqueta: string;
		valor: string | number;
		tono?: ClassValue | false | 0;
		href?: ResolvedPathname;
		class?: ClassValue | false;
		children?: Snippet;
	} = $props();
</script>

<svelte:element
	this={href ? 'a' : 'article'}
	{href}
	class={['flex flex-col gap-1 seccion', href && 'hover:border-primary', clase]}
>
	<span class="text-sm text-suave">{etiqueta}</span>
	<span class={['text-xl font-semibold tabular-nums xl:text-2xl', tono]}>{valor}</span>
	{#if children}<span class="text-xs text-suave empty:hidden">{@render children()}</span>{/if}
</svelte:element>
