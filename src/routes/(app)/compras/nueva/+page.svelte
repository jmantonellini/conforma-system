<script lang="ts">
	import { EncabezadoPagina, PageLayout } from '#lib/ui/index.ts';
	import FormOrdenCompra from '#lib/modulos/compras/componentes/FormOrdenCompra.svelte';
</script>

<PageLayout>
	<EncabezadoPagina
		titulo="Nueva orden de compra"
		volver={{ href: '/compras', etiqueta: 'Órdenes de compra' }}
	/>
	<FormOrdenCompra />
</PageLayout>
