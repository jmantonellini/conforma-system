<script lang="ts">
	import { deRuta } from '#lib/ui/index.ts';
	import ComprobanteForm from '#lib/modulos/finanzas/componentes/ComprobanteForm.svelte';
	import { getComprobante } from '#lib/modulos/finanzas/compras.remote.ts';

	const id = deRuta('/(app)/finanzas/compras/[id=entero]/editar', ({ id }) => id);
	const comprobante = $derived(await getComprobante(id()));
</script>

{#key comprobante.id}
	<ComprobanteForm {comprobante} />
{/key}
