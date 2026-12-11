<script lang="ts">
	import Icono from './Icono.svelte';
	import { claseStatus } from './colores';
	import { filtrar, lista } from './url-filtros';

	type Opcion = { valor: string; etiqueta: string; color?: string | null };

	let {
		etiqueta,
		clave,
		opciones,
		multiple = true
	}: {
		etiqueta: string;
		clave: string;
		opciones: Opcion[];
		multiple?: boolean;
	} = $props();

	const id = $props.id();
	const elegidos = $derived(lista(clave));
	const nombres = $derived(
		opciones.filter((opcion) => elegidos.includes(opcion.valor)).map((opcion) => opcion.etiqueta)
	);
	const resumen = $derived(
		nombres.length > 2 ? `${nombres[0]} +${nombres.length - 1}` : nombres.join(', ')
	);

	function elegir(valor: string, menu: HTMLElement | null) {
		if (!multiple) {
			menu?.hidePopover();
			return filtrar({ [clave]: elegidos.includes(valor) ? null : valor });
		}
		const nuevos = elegidos.includes(valor)
			? elegidos.filter((elegido) => elegido !== valor)
			: [...elegidos, valor];
		return filtrar({ [clave]: nuevos.join(',') });
	}
</script>

<div class="join shrink-0">
	<button
		type="button"
		class={[
			'btn join-item font-normal btn-sm',
			nombres.length ? 'btn-soft btn-primary' : 'border-dashed border-base-300 btn-ghost'
		]}
		popovertarget={id}
		style:anchor-name="--{id}"
	>
		{#if nombres.length}
			<span class="text-base-content/60">{etiqueta}:</span>
			<span class="max-w-40 truncate">{resumen}</span>
		{:else}
			<Icono nombre="mas_simple" class="size-3.5" />
			{etiqueta}
		{/if}
	</button>
	{#if nombres.length}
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
<ul
	{id}
	popover
	class="menu dropdown max-h-80 w-60 flex-nowrap overflow-y-auto rounded-box border border-base-300 bg-base-100 p-1.5 shadow-lg"
	style:position-anchor="--{id}"
>
	{#each opciones as opcion (opcion.valor)}
		{@const activo = elegidos.includes(opcion.valor)}
		<li>
			<button
				type="button"
				class="justify-start"
				aria-pressed={activo}
				onclick={(evento) => elegir(opcion.valor, evento.currentTarget.closest('ul'))}
			>
				{#if multiple}
					<input
						type="checkbox"
						class="checkbox checkbox-xs"
						checked={activo}
						tabindex="-1"
						aria-hidden="true"
					/>
				{:else}
					<Icono nombre="check" class={['size-3.5', !activo && 'invisible'].join(' ')} />
				{/if}
				{#if opcion.color !== undefined}
					<span class={['status', claseStatus(opcion.color)]}></span>
				{/if}
				<span class="truncate">{opcion.etiqueta}</span>
			</button>
		</li>
	{/each}
</ul>
