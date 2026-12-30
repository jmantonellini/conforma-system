<script lang="ts">
	import { CATALOGO_PERMISOS } from '#lib/modulos/configuracion/permisos.ts';
	import {
		ETIQUETAS_MODULO,
		MODULOS_CONTRATABLES,
		modulosActivos
	} from '#lib/modulos/configuracion/modulos.ts';
	import type { HTMLInputAttributes } from 'svelte/elements';

	let {
		seleccionados = $bindable([]),
		campo
	}: {
		seleccionados?: string[];
		campo?: (modulo: string) => HTMLInputAttributes;
	} = $props();

	const etiqueta = (modulo: string) =>
		CATALOGO_PERMISOS.find((entrada) => entrada.modulo === modulo)?.etiqueta ??
		ETIQUETAS_MODULO[modulo] ??
		modulo;
	const faltan = (requiere: readonly string[]) =>
		requiere.filter((modulo) => !seleccionados.includes(modulo));

	function alternar(modulo: string, marcado: boolean) {
		const elegidos = marcado
			? [...seleccionados, modulo]
			: seleccionados.filter((m) => m !== modulo);
		const activos: ReadonlySet<string> = modulosActivos(elegidos);
		seleccionados = elegidos.filter((m) => activos.has(m));
	}
</script>

<fieldset class="fieldset">
	<legend class="fieldset-legend">Módulos</legend>
	<p class="label mb-1 text-wrap">
		Contactos, personal, tareas, inicio y configuración están siempre incluidos.
	</p>
	{#each MODULOS_CONTRATABLES as { modulo, requiere } (modulo)}
		{@const pendientes = faltan(requiere)}
		<label class="label py-1 text-base-content">
			<input
				{...campo?.(modulo)}
				type="checkbox"
				class="checkbox checkbox-sm"
				value={modulo}
				disabled={pendientes.length > 0}
				checked={seleccionados.includes(modulo)}
				onchange={(evento) => alternar(modulo, evento.currentTarget.checked)}
			/>
			<span>{etiqueta(modulo)}</span>
			{#if pendientes.length}
				<span class="text-xs text-tenue">
					necesita {pendientes.map(etiqueta).join(' y ')}
				</span>
			{/if}
		</label>
	{/each}
</fieldset>
