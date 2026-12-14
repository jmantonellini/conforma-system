<script lang="ts">
	import { deRuta } from '$lib/ui';
	import { page } from '$app/state';
	import ComprobanteForm from '$lib/modulos/finanzas/componentes/ComprobanteForm.svelte';
	import { getComprobante } from '$lib/modulos/finanzas/compras.remote';

	const id = deRuta('/(app)/finanzas/compras/[id]/editar', () => Number(page.params.id));
	const comprobante = $derived(await getComprobante(id()));
</script>

{#key comprobante.id}
	<ComprobanteForm {comprobante} />
{/key}
