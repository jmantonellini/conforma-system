<script lang="ts">
	import { page } from '$app/state';
	import ComprobanteForm from '$lib/modulos/finanzas/componentes/ComprobanteForm.svelte';
	import { getComprobante } from '$lib/modulos/finanzas/compras.remote';

	const comprobante = $derived(await getComprobante(Number(page.params.id)));
</script>

{#key comprobante.id}
	<ComprobanteForm {comprobante} />
{/key}
