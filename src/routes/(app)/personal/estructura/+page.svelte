<script lang="ts">
	import { EncabezadoPagina, PageLayout } from '#lib/ui/index.ts';
	import EstructuraPersonal from '#lib/modulos/personal/componentes/EstructuraPersonal.svelte';
</script>

<PageLayout>
	<EncabezadoPagina
		titulo="Departamentos y puestos"
		descripcion="Para agrupar y filtrar a los empleados."
	/>
	<div class="grid items-start gap-pagina lg:grid-cols-2">
		<EstructuraPersonal tipo="departamentos" />
		<EstructuraPersonal tipo="puestos" />
	</div>
</PageLayout>
