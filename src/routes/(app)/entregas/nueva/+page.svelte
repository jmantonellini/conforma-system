<script lang="ts">
	import { EncabezadoPagina, PageLayout } from '#lib/ui/index.ts';
	import FormOrdenEntrega from '#lib/modulos/entregas/componentes/FormOrdenEntrega.svelte';
</script>

<PageLayout>
	<EncabezadoPagina
		titulo="Nueva orden de entrega"
		volver={{ href: '/entregas', etiqueta: 'Órdenes de entrega' }}
	/>
	<FormOrdenEntrega />
</PageLayout>
