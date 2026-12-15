<script lang="ts">
	import { FormFieldWrapper, Icono, Modal, SearchSelect } from '#lib/ui/index.ts';
	import { guardarPlantillaInsumos } from '#lib/modulos/cotizaciones/plantillas.remote.ts';
	import type { PlantillaInsumos } from '#lib/modulos/cotizaciones/tipos.ts';
	import { getInsumosVenta } from '#lib/modulos/ventas/catalogo.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';

	type Item = {
		id: number;
		codigo: string;
		nombre: string;
		unidad: string;
		activo: boolean;
		cantidad: number | null;
	};

	let { onGuardada }: { onGuardada?: (id: number) => void } = $props();
	let open = $state(false);
	let id = $state<number>();
	let nombre = $state('');
	let descripcion = $state('');
	let items = $state<Item[]>([]);
	let guardando = $state(false);

	const catalogo = $derived(open ? getInsumosVenta({ documento: 'cotizaciones' }) : null);
	const opciones = $derived(
		(catalogo?.current?.data ?? [])
			.filter((insumo) => !items.some((item) => item.id === insumo.id))
			.map((insumo) => ({ value: String(insumo.id), label: `${insumo.codigo} - ${insumo.nombre}` }))
	);
	const valida = $derived(
		!!nombre.trim() && items.length > 0 && items.every((item) => (item.cantidad ?? 0) >= 0.0001)
	);

	export function abrir(plantilla?: PlantillaInsumos) {
		id = plantilla?.id;
		nombre = plantilla?.nombre ?? '';
		descripcion = plantilla?.descripcion ?? '';
		items = plantilla?.items.map((item) => ({ ...item })) ?? [];
		open = true;
	}

	function agregar(valor: string) {
		const insumo = catalogo?.current?.data.find((item) => item.id === Number(valor));
		if (!insumo) return;
		items.push({
			id: insumo.id,
			codigo: insumo.codigo,
			nombre: insumo.nombre,
			unidad: insumo.unidad,
			activo: true,
			cantidad: 1
		});
	}

	async function guardar() {
		if (!valida || guardando) return;
		guardando = true;
		try {
			const guardada = await guardarPlantillaInsumos({
				id,
				nombre,
				descripcion,
				items: items.map((item) => ({ insumo_id: item.id, cantidad: item.cantidad ?? 0 }))
			});
			open = false;
			if (onGuardada) onGuardada(guardada);
			else toast.success(id ? 'Plantilla actualizada' : 'Plantilla creada');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar la plantilla'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open
	lateral
	titulo={id ? 'Editar plantilla' : 'Nueva plantilla de insumos'}
	descripcion="Los cambios valen para las próximas cotizaciones; las que ya la usaron no se modifican."
	accion={{
		etiqueta: id ? 'Guardar cambios' : 'Crear plantilla',
		pendiente: guardando,
		deshabilitada: !valida,
		onclick: guardar
	}}
>
	<FormFieldWrapper label="Nombre" id="plantilla-nombre" required>
		<input
			id="plantilla-nombre"
			class="input"
			maxlength="120"
			placeholder="Ej.: Escape completo, materiales base"
			bind:value={nombre}
		/>
	</FormFieldWrapper>
	<FormFieldWrapper label="Descripción (opcional)" id="plantilla-descripcion">
		<input id="plantilla-descripcion" class="input" bind:value={descripcion} />
	</FormFieldWrapper>

	<SearchSelect
		id="plantilla-agregar"
		label="Agregar insumo"
		placeholder={catalogo?.ready ? 'Buscar por código o nombre...' : 'Cargando insumos...'}
		disabled={!catalogo?.ready}
		options={opciones}
		field={{ value: () => '' }}
		onChange={agregar}
	/>

	{#if items.length}
		<ul class="divide-y divide-base-300 text-sm">
			{#each items as item, indice (item.id)}
				<li class="flex items-center gap-grupo py-2">
					<div class="min-w-0 flex-1">
						<p class="truncate">{item.nombre}</p>
						<p class="secundario">
							<span class="font-mono">{item.codigo}</span>
							{#if !item.activo}
								<span class="badge badge-soft badge-xs badge-warning">Dado de baja</span>
							{/if}
						</p>
					</div>
					<input
						class="input w-24 text-right input-sm"
						type="number"
						min="0.0001"
						step="any"
						aria-label="Cantidad de {item.nombre}"
						bind:value={item.cantidad}
					/>
					<span class="w-14 truncate text-xs text-suave">{item.unidad}</span>
					<button
						type="button"
						class="btn btn-square btn-ghost btn-xs"
						aria-label="Quitar {item.nombre}"
						onclick={() => items.splice(indice, 1)}
					>
						<Icono nombre="cerrar" />
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-suave">Todavía no agregaste insumos.</p>
	{/if}
</Modal>
