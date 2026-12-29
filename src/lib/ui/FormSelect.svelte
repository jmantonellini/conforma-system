<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import type { HTMLSelectAttributes } from 'svelte/elements';
	import FormFieldWrapper from './FormFieldWrapper.svelte';

	const uid = $props.id();
	let {
		label,
		id = uid,
		ayuda,
		contenedor,
		campo,
		required = false,
		asterisco = required,
		vacia,
		opciones = [],
		etiquetas = {},
		lista = [],
		class: clase,
		value = $bindable(),
		children,
		...resto
	}: Omit<HTMLSelectAttributes, 'id' | 'value' | 'required'> & {
		label: string;
		id?: string;
		ayuda?: string;
		contenedor?: string;
		campo?: object;
		required?: boolean;
		asterisco?: boolean;
		vacia?: string;
		opciones?: readonly T[];
		etiquetas?: Record<string, string>;
		lista?: readonly { id: number; nombre: string; apellido?: string | null }[];
		value?: T;
		children?: Snippet;
	} = $props();
</script>

{#snippet elegibles()}
	{#if vacia}<option value="">{vacia}</option>{/if}
	{#each opciones as opcion (opcion)}
		<option value={opcion}>{etiquetas[String(opcion)]}</option>
	{/each}
	{@render children?.()}
	{#each lista as { id, nombre, apellido } (id)}
		<option value={String(id)}>{apellido ? `${nombre} ${apellido}` : nombre}</option>
	{/each}
{/snippet}

<FormFieldWrapper {label} {id} {ayuda} required={asterisco} class={contenedor}>
	{#if campo}
		<select {id} class={['select', clase]} {required} {...campo} {...resto}>
			{@render elegibles()}
		</select>
	{:else}
		<select {id} class={['select', clase]} {required} {...resto} bind:value>
			{@render elegibles()}
		</select>
	{/if}
</FormFieldWrapper>
