<script lang="ts" generics="T extends string | number | null | undefined">
	import type { HTMLInputAttributes, HTMLTextareaAttributes } from 'svelte/elements';
	import FormFieldWrapper from './FormFieldWrapper.svelte';

	const uid = $props.id();
	let {
		label,
		id = uid,
		ayuda,
		error,
		contenedor,
		campo,
		required = false,
		asterisco = required,
		rows,
		class: clase,
		value = $bindable('' as T),
		...resto
	}: Omit<HTMLInputAttributes, 'id' | 'value' | 'required'> & {
		label: string;
		id?: string;
		ayuda?: string;
		error?: string;
		contenedor?: string;
		campo?: object;
		required?: boolean;
		asterisco?: boolean;
		rows?: number;
		value?: T;
	} = $props();
</script>

<FormFieldWrapper {label} {id} {ayuda} {error} required={asterisco} class={contenedor}>
	{#if rows}
		{@const atributos = { required, ...campo, ...resto } as HTMLTextareaAttributes}
		{#if campo}
			<textarea {id} class={['textarea', clase]} {rows} {...atributos}></textarea>
		{:else}
			<textarea {id} class={['textarea', clase]} {rows} {...atributos} bind:value></textarea>
		{/if}
	{:else if campo}
		<input {id} class={['input', clase]} {required} {...campo} {...resto} />
	{:else}
		<input {id} class={['input', clase]} {required} {...resto} bind:value />
	{/if}
</FormFieldWrapper>
