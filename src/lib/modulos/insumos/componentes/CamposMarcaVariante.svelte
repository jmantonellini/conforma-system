<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { FormFieldWrapper } from '#lib/ui/index.ts';
	import { getMarcasYVariantes } from '#lib/modulos/insumos/insumos.remote.ts';

	let {
		campoMarca,
		campoVariante
	}: { campoMarca: HTMLInputAttributes; campoVariante: HTMLInputAttributes } = $props();

	const id = $props.id();
	const { marcas, variantes } = $derived(await getMarcasYVariantes());
</script>

<FormFieldWrapper label="Marca" id="marca">
	<input
		id="marca"
		class="input"
		autocomplete="off"
		maxlength="60"
		{...campoMarca}
		list="{id}-marcas"
	/>
	<datalist id="{id}-marcas">
		{#each marcas as marca (marca)}<option value={marca}></option>{/each}
	</datalist>
</FormFieldWrapper>
<FormFieldWrapper label="Variante" id="variante" ayuda="Talle, medida, color o contenido">
	<input
		id="variante"
		class="input"
		autocomplete="off"
		maxlength="60"
		{...campoVariante}
		list="{id}-variantes"
	/>
	<datalist id="{id}-variantes">
		{#each variantes as variante (variante)}<option value={variante}></option>{/each}
	</datalist>
</FormFieldWrapper>
