<script lang="ts">
	import { Can } from '#lib/ui/index.ts';
	import { Modulos } from '#lib/tipos.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<Can modulo={Modulos.CONFIGURACION}>
	{@render children()}
</Can>
