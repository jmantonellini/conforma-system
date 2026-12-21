<script lang="ts">
	import { Icono, Modal } from '#lib/ui/index.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { getAsiento } from '../contabilidad.remote';
	import type { Libro } from '../contabilidad';
	import RenglonesAsiento from './RenglonesAsiento.svelte';

	let { libro, id }: { libro: Libro; id: number } = $props();

	let abierto = $state(false);
</script>

<button type="button" class="btn btn-sm" onclick={() => (abierto = true)}>Ver asiento</button>

<Modal bind:open={abierto} titulo="Asiento contable" ancho="lg">
	{@const consulta = getAsiento({ libro, id })}
	{@const asiento = await consulta}
	{#if asiento}
		<p class="text-sm text-suave">{formatearFecha(asiento.fecha)} · {asiento.concepto}</p>
		<RenglonesAsiento renglones={asiento.renglones} />
		{#if asiento.problemas.length}
			<div role="alert" class="alert alert-soft text-sm alert-warning">
				<Icono nombre="alerta" />
				<ul>
					{#each asiento.problemas as problema (problema)}<li>{problema}</li>{/each}
				</ul>
			</div>
		{/if}
	{:else}
		<p class="text-sm text-suave">
			Este comprobante no genera asiento: está anulado, sin autorizar o es un saldo inicial.
		</p>
	{/if}
</Modal>
