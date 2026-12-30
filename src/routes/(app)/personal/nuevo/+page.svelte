<script lang="ts">
	import { EncabezadoPagina, PageLayout } from '#lib/ui/index.ts';
	import FormEmpleado from '#lib/modulos/personal/componentes/FormEmpleado.svelte';
</script>

<PageLayout>
	<EncabezadoPagina titulo="Nuevo empleado" volver={{ href: '/personal', etiqueta: 'Empleados' }} />
	<FormEmpleado />
</PageLayout>
