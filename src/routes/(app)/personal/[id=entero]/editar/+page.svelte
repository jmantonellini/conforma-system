<script lang="ts">
	import { EncabezadoPagina, PageLayout, deRuta } from '#lib/ui/index.ts';
	import FormEmpleado from '#lib/modulos/personal/componentes/FormEmpleado.svelte';
	import { getFichaEmpleado } from '#lib/modulos/personal/personal.remote.ts';
	import { nombreCompleto } from '#lib/modulos/personal/tipos.ts';

	const id = deRuta('/(app)/personal/[id=entero]/editar', ({ id }) => id);
	const empleado = $derived(await getFichaEmpleado(id()));
</script>

<PageLayout>
	<EncabezadoPagina
		titulo="Editar ficha"
		volver={{ href: `/personal/${empleado.id}`, etiqueta: nombreCompleto(empleado) }}
	/>
	<FormEmpleado inicial={empleado} />
</PageLayout>
