<script lang="ts">
	import { page } from '$app/state';
	import { FormFieldWrapper, Icono, Modal } from '$lib/ui';
	import { confirmarYEjecutar } from '$lib/ui/confirmar.svelte';
	import PlantillaInsumosEditor from '$lib/modulos/cotizaciones/componentes/PlantillaInsumosEditor.svelte';
	import {
		eliminarPlantillaInsumos,
		getPlantillasInsumos
	} from '$lib/modulos/cotizaciones/plantillas.remote';
	import type { MaterialPlantilla } from '$lib/modulos/cotizaciones/tipos';
	import { can } from '$lib/utils/permissions';
	import { formatearMoneda } from '$lib/utils/precios';

	type Destino = 'lineas' | 'trabajo';
	type Props = {
		onLineas: (materiales: MaterialPlantilla[]) => void;
		onTrabajo: (nombre: string, materiales: MaterialPlantilla[]) => void;
		onComposicion: (lineaId: number, materiales: MaterialPlantilla[]) => void;
	};

	let { onLineas, onTrabajo, onComposicion }: Props = $props();
	let open = $state(false);
	let editor = $state<PlantillaInsumosEditor>();
	let lineaId = $state<number | null>(null);
	let plantillaId = $state('');
	let destinoElegido = $state<Destino>('trabajo');

	const consulta = $derived(open ? getPlantillasInsumos() : null);
	const plantillas = $derived(consulta?.current ?? []);
	const plantilla = $derived(plantillas.find((item) => String(item.id) === plantillaId));
	const materiales = $derived(
		(plantilla?.items ?? [])
			.filter((item) => item.activo)
			.map((item) => ({ ...item, costo_unitario: item.costo_unitario ?? 0 }))
	);
	const bajas = $derived((plantilla?.items.length ?? 0) - materiales.length);
	const conDecimales = $derived(materiales.some((item) => !Number.isInteger(item.cantidad)));
	const destino = $derived<Destino>(conDecimales ? 'trabajo' : destinoElegido);
	const costo = $derived(
		materiales.reduce((suma, item) => suma + item.cantidad * item.costo_unitario, 0)
	);
	const puede = (accion: string) => can(page.data.user, page.data.permisos, 'cotizaciones', accion);

	export function abrir(linea: number | null = null) {
		lineaId = linea;
		plantillaId = '';
		destinoElegido = 'trabajo';
		open = true;
	}

	async function eliminar() {
		if (!plantilla) return;
		const { id, nombre } = plantilla;
		const eliminada = await confirmarYEjecutar({
			mensaje: `¿Eliminar la plantilla ${nombre}? Las cotizaciones que ya la usaron no cambian.`,
			ejecutar: () => eliminarPlantillaInsumos(id),
			exito: 'Plantilla eliminada'
		});
		if (eliminada) plantillaId = '';
	}

	function cargar() {
		if (!plantilla || !materiales.length) return;
		if (lineaId !== null) onComposicion(lineaId, materiales);
		else if (destino === 'lineas') onLineas(materiales);
		else onTrabajo(plantilla.nombre, materiales);
		open = false;
	}
</script>

<Modal
	bind:open
	lateral
	titulo="Cargar plantilla de insumos"
	descripcion="Se usan los costos actuales del catálogo. Después podés cambiar lo que haga falta."
	accion={{ etiqueta: 'Cargar insumos', deshabilitada: !materiales.length, onclick: cargar }}
>
	{#if consulta?.error}
		<p class="alert alert-soft alert-error">No se pudieron cargar las plantillas.</p>
	{:else if !consulta?.ready}
		<span class="loading mx-auto loading-spinner"></span>
	{:else if !plantillas.length}
		<p class="text-sm text-suave">
			Todavía no hay plantillas. Creá una con los insumos que más repetís.
		</p>
		{#if puede('create')}
			<button
				type="button"
				class="btn self-start btn-outline btn-sm"
				onclick={() => editor?.abrir()}
			>
				<Icono nombre="mas_simple" /> Nueva plantilla
			</button>
		{/if}
	{:else}
		<FormFieldWrapper label="Plantilla" id="plantilla-insumos">
			<select id="plantilla-insumos" class="select" bind:value={plantillaId}>
				<option value="">Seleccionar plantilla...</option>
				{#each plantillas as opcion (opcion.id)}
					<option value={String(opcion.id)}>{opcion.nombre} ({opcion.items.length})</option>
				{/each}
			</select>
		</FormFieldWrapper>
		<div class="flex flex-wrap gap-grupo">
			{#if puede('create')}
				<button type="button" class="btn btn-outline btn-sm" onclick={() => editor?.abrir()}>
					<Icono nombre="mas_simple" /> Nueva plantilla
				</button>
			{/if}
			{#if plantilla && puede('edit')}
				<button type="button" class="btn btn-ghost btn-sm" onclick={() => editor?.abrir(plantilla)}>
					Editar
				</button>
			{/if}
			{#if plantilla && puede('delete')}
				<button type="button" class="btn btn-ghost btn-sm hover:text-error" onclick={eliminar}>
					Eliminar
				</button>
			{/if}
		</div>

		{#if plantilla}
			{#if plantilla.descripcion}
				<p class="text-sm text-suave">{plantilla.descripcion}</p>
			{/if}
			<ul class="divide-y divide-base-300 text-sm">
				{#each materiales as material (material.id)}
					<li class="flex justify-between gap-bloque py-2">
						<span>{material.nombre}</span>
						<span class="whitespace-nowrap text-suave">{material.cantidad} {material.unidad}</span>
					</li>
				{/each}
			</ul>
			<p class="text-sm">
				Costo de materiales: <strong>{formatearMoneda(costo, 'USD')}</strong>
			</p>
			{#if bajas}
				<p class="alert alert-soft text-sm alert-warning">
					{bajas === 1
						? '1 insumo está dado de baja y no se carga.'
						: `${bajas} insumos están dados de baja y no se cargan.`}
				</p>
			{/if}
			{#if lineaId === null}
				<fieldset class="flex flex-col gap-grupo text-sm">
					<legend class="mb-2 font-medium text-fuerte">¿Cómo los cargamos?</legend>
					<label class="flex items-center gap-grupo">
						<input
							type="radio"
							class="radio radio-sm"
							name="destino-plantilla"
							checked={destino === 'trabajo'}
							onchange={() => (destinoElegido = 'trabajo')}
						/>
						Un solo trabajo con estos materiales adentro (recomendado)
					</label>
					<label class="flex items-center gap-grupo">
						<input
							type="radio"
							class="radio radio-sm"
							name="destino-plantilla"
							checked={destino === 'lineas'}
							disabled={conDecimales}
							onchange={() => (destinoElegido = 'lineas')}
						/>
						Una línea interna por insumo
					</label>
					{#if conDecimales}
						<p class="secundario">
							Esta plantilla tiene cantidades con decimales y las líneas solo aceptan enteros.
						</p>
					{/if}
				</fieldset>
			{/if}
		{/if}
	{/if}
</Modal>

<PlantillaInsumosEditor bind:this={editor} onGuardada={(id) => (plantillaId = String(id))} />
