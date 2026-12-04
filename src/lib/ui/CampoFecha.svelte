<script lang="ts">
	import { onMount } from 'svelte';
	import { leerFecha, textoFecha } from '$lib/utils/fechas';
	import Icono from './Icono.svelte';

	let {
		value = $bindable(''),
		id,
		etiqueta,
		required = false,
		disabled = false,
		min,
		max,
		class: clase = '',
		chico = false,
		'aria-label': ariaLabel,
		onchange
	}: {
		value?: string;
		id?: string;
		etiqueta?: string;
		required?: boolean;
		disabled?: boolean;
		min?: string;
		max?: string;
		class?: string;
		chico?: boolean;
		'aria-label'?: string;
		onchange?: (valor: string) => void;
	} = $props();

	const uid = $props.id();
	const popover = `${uid}-calendario`;
	let texto = $derived(textoFecha(value));
	let entrada = $state<HTMLInputElement>();
	let calendario = $state<HTMLElement>();

	onMount(() => {
		import('cally');
	});

	function elegir(nuevo: string) {
		texto = textoFecha(nuevo);
		if (nuevo === value) return;
		value = nuevo;
		onchange?.(nuevo);
	}

	function confirmar() {
		const leido = leerFecha(texto);
		const fueraDeRango = leido && ((min && leido < min) || (max && leido > max));
		if (leido === null || fueraDeRango) {
			texto = textoFecha(value);
			return;
		}
		elegir(leido);
	}

	function alElegirEnCalendario(evento: Event) {
		elegir((evento.target as HTMLInputElement).value);
		calendario?.hidePopover();
		entrada?.focus();
	}
</script>

<label
	class={['input', chico && 'input-sm', clase]}
	style:anchor-name="--{uid}"
	aria-disabled={disabled}
>
	{#if etiqueta}<span class="label">{etiqueta}</span>{/if}
	<input
		bind:this={entrada}
		{id}
		type="text"
		inputmode="numeric"
		autocomplete="off"
		placeholder="dd/mm/aaaa"
		aria-label={ariaLabel ?? etiqueta}
		{required}
		{disabled}
		bind:value={texto}
		onblur={confirmar}
		onkeydown={(evento) => {
			if (evento.key === 'Enter') confirmar();
			if (evento.key === 'ArrowDown' && evento.altKey) calendario?.showPopover();
		}}
	/>
	<button
		type="button"
		class="btn -me-1.5 btn-square btn-ghost text-base-content/60 btn-xs"
		popovertarget={popover}
		aria-label="Abrir calendario"
		tabindex="-1"
		{disabled}
	>
		<Icono nombre="calendario" />
	</button>
</label>
<div
	id={popover}
	popover
	bind:this={calendario}
	class="dropdown dropdown-end rounded-box border border-base-300 bg-base-100 shadow-lg"
	style:position-anchor="--{uid}"
>
	<calendar-date
		class="cally"
		value={value || undefined}
		{min}
		{max}
		locale="es-AR"
		first-day-of-week="1"
		onchange={alElegirEnCalendario}
	>
		<span slot="previous" aria-label="Mes anterior"><Icono nombre="izquierda" /></span>
		<span slot="next" aria-label="Mes siguiente"><Icono nombre="derecha" /></span>
		<calendar-month></calendar-month>
	</calendar-date>
</div>
