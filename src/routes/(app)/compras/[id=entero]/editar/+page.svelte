<script lang="ts">
	import { EncabezadoPagina, PageLayout, deRuta } from '#lib/ui/index.ts';
	import FormOrdenCompra from '#lib/modulos/compras/componentes/FormOrdenCompra.svelte';
	import { getOrdenCompra } from '#lib/modulos/compras/compras.remote.ts';
	import { ESTADOS_EDITABLES } from '#lib/modulos/compras/tipos.ts';

	const id = deRuta('/(app)/compras/[id=entero]/editar', ({ id }) => id);
	const orden = $derived(await getOrdenCompra(id()));
</script>

<PageLayout>
	<EncabezadoPagina
		titulo={`Editar ${orden.codigo}`}
		volver={{ href: `/compras/${orden.id}`, etiqueta: orden.codigo }}
	/>
	{#if ESTADOS_EDITABLES.includes(orden.estado)}
		<FormOrdenCompra inicial={orden} />
	{:else}
		<div role="alert" class="alert alert-soft alert-warning">
			Esta orden ya tiene mercadería recibida o está cerrada: no se puede editar.
		</div>
	{/if}
</PageLayout>
