<script lang="ts">
	import { page } from '$app/state';
	import { Can, Highlight, Icono, Listado, parametro } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import PlantillaInsumosEditor from '#lib/modulos/cotizaciones/componentes/PlantillaInsumosEditor.svelte';
	import {
		eliminarPlantillaInsumos,
		getPlantillasInsumos
	} from '#lib/modulos/cotizaciones/plantillas.remote.ts';
	import type { PlantillaInsumos } from '#lib/modulos/cotizaciones/tipos.ts';
	import { can, tieneImportes } from '#lib/utils/permissions.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const plantillas = $derived(await getPlantillasInsumos());
	const busqueda = $derived(parametro('search'));
	const visibles = $derived.by(() => {
		const texto = busqueda.trim().toLowerCase();
		return plantillas.filter((plantilla) =>
			[plantilla.nombre, plantilla.descripcion, ...plantilla.items.map((item) => item.nombre)].some(
				(valor) => valor?.toLowerCase().includes(texto)
			)
		);
	});
	const veImportes = $derived(tieneImportes(page.data.user, page.data.permisos, 'cotizaciones'));
	const puedeEditar = $derived(can(page.data.user, page.data.permisos, 'cotizaciones', 'edit'));
	let editor = $state<PlantillaInsumosEditor>();

	const costo = (plantilla: PlantillaInsumos) =>
		plantilla.items
			.filter((item) => item.activo)
			.reduce((suma, item) => suma + item.cantidad * (item.costo_unitario ?? 0), 0);
</script>

<Listado
	titulo="Plantillas de insumos"
	datos={visibles}
	buscar="Nombre o insumo..."
	vacio={busqueda
		? 'Ninguna plantilla coincide con la búsqueda'
		: 'Creá una plantilla con los insumos que más repetís en las cotizaciones'}
>
	{#snippet acciones()}
		<Can modulo="cotizaciones" accion="create">
			<button type="button" class="btn btn-primary btn-sm" onclick={() => editor?.abrir()}>
				<Icono nombre="mas_simple" /> Nueva plantilla
			</button>
		</Can>
	{/snippet}
	{#snippet header()}
		<th>Nombre</th>
		<th>Insumos</th>
		{#if veImportes}<th class="text-right">Costo actual</th>{/if}
		<th></th>
	{/snippet}
	{#snippet row(plantilla: PlantillaInsumos)}
		<td>
			{#if puedeEditar}
				<button
					type="button"
					class="enlace-fila cursor-pointer text-left"
					onclick={() => editor?.abrir(plantilla)}
				>
					<Highlight text={plantilla.nombre} query={busqueda} />
				</button>
			{:else}
				<span class="font-medium"><Highlight text={plantilla.nombre} query={busqueda} /></span>
			{/if}
			{#if plantilla.descripcion}<p class="secundario">{plantilla.descripcion}</p>{/if}
		</td>
		<td>
			<p>{plantilla.items.length}</p>
			<p class="secundario max-w-md truncate">
				{plantilla.items.map((item) => item.nombre).join(', ')}
			</p>
		</td>
		{#if veImportes}
			<td class="numero">{formatearMoneda(costo(plantilla), 'USD')}</td>
		{/if}
		<td class="w-0">
			<Can modulo="cotizaciones" accion="delete">
				<button
					type="button"
					class="btn btn-square btn-ghost text-tenue btn-sm hover:text-error"
					title="Eliminar"
					aria-label="Eliminar {plantilla.nombre}"
					onclick={() =>
						confirmarYEjecutar({
							mensaje: `¿Eliminar la plantilla ${plantilla.nombre}? Las cotizaciones que ya la usaron no cambian.`,
							ejecutar: () => eliminarPlantillaInsumos(plantilla.id),
							exito: 'Plantilla eliminada'
						})}
				>
					<Icono nombre="papelera" />
				</button>
			</Can>
		</td>
	{/snippet}
</Listado>

<PlantillaInsumosEditor bind:this={editor} />
