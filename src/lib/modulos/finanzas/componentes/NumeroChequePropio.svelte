<script lang="ts">
	import { FormFieldWrapper } from '#lib/ui/index.ts';
	import { getProximoCheque } from '../chequeras.remote';

	let {
		id,
		cuentaId,
		electronico = false,
		excluir = [],
		value = $bindable('')
	}: {
		id: string;
		cuentaId?: number;
		electronico?: boolean;
		excluir?: string[];
		value?: string;
	} = $props();

	const proximo = $derived(
		cuentaId && !electronico ? await getProximoCheque({ cuenta_id: cuentaId, excluir }) : null
	);
</script>

<FormFieldWrapper label="Número" {id} required>
	<input
		{id}
		class="input font-mono"
		required
		maxlength="30"
		placeholder={proximo ?? ''}
		bind:value
	/>
	{#if proximo && proximo !== value.replace(/^0+/, '')}
		<button
			type="button"
			class="link self-start text-xs link-primary"
			onclick={() => (value = proximo)}
		>
			Usar el próximo de la chequera: N° {proximo}
		</button>
	{/if}
</FormFieldWrapper>
