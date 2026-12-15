<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { Confirmacion, Toaster } from '#lib/ui/index.ts';
	import { beforeNavigate } from '$app/navigation';
	import { page, updated } from '$app/state';

	let { children } = $props();

	beforeNavigate(({ willUnload, to, cancel, shallow, type }) => {
		if (shallow && type === 'goto') return;
		if (updated.current && !willUnload && to?.url) {
			cancel();
			location.href = to.url.href;
		}
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>{page.error ? `${page.status} | Conforma` : 'Conforma'}</title>
</svelte:head>
<Toaster />
<Confirmacion />
{@render children()}
