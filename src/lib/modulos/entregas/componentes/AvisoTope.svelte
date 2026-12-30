<script lang="ts">
	import { Icono } from '#lib/ui/index.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { nivelTope, porcentajeTope, type TopeVisible } from '../tope';

	let { tope }: { tope: TopeVisible | null } = $props();

	const nivel = $derived(tope && nivelTope(tope.uso));
</script>

{#if tope && nivel}
	<div
		role="status"
		class={['alert alert-soft', nivel === 'excedido' ? 'alert-error' : 'alert-warning']}
	>
		<Icono nombre="alerta" />
		<p class="text-sm text-base-content">
			Con esta orden, el lugar llega al {porcentajeTope(tope.uso)} de su tope mensual{#if tope.importes}:
				{formatearMoneda(tope.importes.entregado + tope.importes.en_curso)} de
				{formatearMoneda(tope.importes.tope)}{/if}. Es solo un aviso.
		</p>
	</div>
{/if}
