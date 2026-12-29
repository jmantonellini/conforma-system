<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import CampoFecha from './CampoFecha.svelte';
	import FormFieldWrapper from './FormFieldWrapper.svelte';

	const uid = $props.id();
	let {
		label,
		id = uid,
		ayuda,
		contenedor,
		required = false,
		asterisco = required,
		value = $bindable(''),
		...resto
	}: ComponentProps<typeof CampoFecha> & {
		label: string;
		id?: string;
		ayuda?: string;
		contenedor?: string;
		asterisco?: boolean;
	} = $props();
</script>

<FormFieldWrapper {label} {id} {ayuda} required={asterisco} class={contenedor}>
	<CampoFecha {id} {required} {...resto} bind:value />
</FormFieldWrapper>
