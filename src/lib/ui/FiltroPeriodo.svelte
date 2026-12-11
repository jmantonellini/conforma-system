<script lang="ts">
	import CampoFecha from './CampoFecha.svelte';
	import Icono from './Icono.svelte';
	import { filtrar, parametro } from './url-filtros';
	import { PERIODOS, etiquetaPeriodo, resolverPeriodo, valorRango } from '$lib/utils/periodos';

	let { etiqueta, clave }: { etiqueta: string; clave: string } = $props();

	const id = $props.id();
	const valor = $derived(parametro(clave));
	const texto = $derived(etiquetaPeriodo(valor));
	const rango = $derived(resolverPeriodo(valor));

	let desde = $state('');
	let hasta = $state('');

	function abrir() {
		desde = rango?.desde ?? '';
		hasta = rango?.hasta ?? '';
	}

	function elegir(nuevo: string, menu: HTMLElement | null) {
		menu?.hidePopover();
		return filtrar({ [clave]: nuevo });
	}
</script>

<div class="join shrink-0">
	<button
		type="button"
		class={[
			'btn join-item font-normal btn-sm',
			texto ? 'btn-soft btn-primary' : 'border-dashed border-base-300 btn-ghost'
		]}
		popovertarget={id}
		style:anchor-name="--{id}"
		onclick={abrir}
	>
		{#if texto}
			<span class="text-base-content/60">{etiqueta}:</span>
			{texto}
		{:else}
			<Icono nombre="calendario" class="size-3.5" />
			{etiqueta}
		{/if}
	</button>
	{#if texto}
		<button
			type="button"
			class="btn join-item btn-square btn-soft btn-primary btn-sm"
			aria-label="Quitar filtro {etiqueta}"
			onclick={() => filtrar({ [clave]: null })}
		>
			<Icono nombre="cerrar" class="size-3.5" />
		</button>
	{/if}
</div>
<div
	{id}
	popover
	class="dropdown w-64 rounded-box border border-base-300 bg-base-100 p-1.5 shadow-lg"
	style:position-anchor="--{id}"
>
	<ul class="menu w-full p-0">
		{#each PERIODOS as periodo (periodo.valor)}
			<li>
				<button
					type="button"
					class={[valor === periodo.valor && 'menu-active']}
					onclick={(evento) => elegir(periodo.valor, evento.currentTarget.closest('[popover]'))}
				>
					{periodo.etiqueta}
				</button>
			</li>
		{/each}
	</ul>
	<form
		class="mt-1 grid grid-cols-2 gap-2 border-t border-base-300 p-2"
		onsubmit={(evento) => {
			evento.preventDefault();
			elegir(valorRango(desde, hasta), evento.currentTarget.closest('[popover]'));
		}}
	>
		<div class="text-xs text-base-content/60">
			Desde
			<CampoFecha bind:value={desde} chico aria-label="Desde" />
		</div>
		<div class="text-xs text-base-content/60">
			Hasta
			<CampoFecha bind:value={hasta} min={desde || undefined} chico aria-label="Hasta" />
		</div>
		<button type="submit" class="btn col-span-2 btn-primary btn-xs" disabled={!desde && !hasta}>
			Aplicar
		</button>
	</form>
</div>
