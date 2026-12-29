<script lang="ts">
	import { EncabezadoPagina, PageLayout, deRuta } from '#lib/ui/index.ts';
	import FormOrdenEntrega from '#lib/modulos/entregas/componentes/FormOrdenEntrega.svelte';
	import { getOrdenEntrega } from '#lib/modulos/entregas/ordenes.remote.ts';
	import { admiteAccion } from '#lib/modulos/entregas/tipos.ts';

	const id = deRuta('/(app)/entregas/[id=entero]/editar', ({ id }) => id);
	const orden = $derived(await getOrdenEntrega(id()));
</script>

<PageLayout>
	<EncabezadoPagina
		titulo={`Editar ${orden.codigo}`}
		volver={{ href: `/entregas/${orden.id}`, etiqueta: orden.codigo }}
	/>
	{#if admiteAccion(orden.estado, 'editar')}
		<FormOrdenEntrega inicial={orden} />
	{:else}
		<div role="alert" class="alert alert-soft alert-warning">
			Esta orden ya se preparó: para cambiarla, el depósito tiene que volverla a preparación.
		</div>
	{/if}
</PageLayout>
