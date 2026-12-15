<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import Icono from './Icono.svelte';

	let { ruta }: { ruta: string } = $props();

	const href = $derived.by(() => {
		const params = new SvelteURLSearchParams(page.url.search);
		params.delete('page');
		params.delete('vista');
		return `${resolve(ruta.slice(1) as Path as '')}${params.size ? `?${params}` : ''}`;
	});
</script>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
<a class="btn btn-ghost btn-sm" {href} data-sveltekit-reload download title="Exportar a Excel">
	<Icono nombre="archivo" class="size-4" />
	<span class="max-sm:hidden">Excel</span>
</a>
