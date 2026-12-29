<script module lang="ts">
	export type InsumoLote = {
		id: number;
		codigo: string;
		nombre: string;
		unidad: string;
		stock: number;
		controla_stock?: boolean;
	};
	export type FilaLote = {
		clave: number;
		insumo_id: string;
		presentacion_id: string;
		cantidad: string;
	};
	export type EmpleadoLote = { id: number; nombre: string; apellido: string | null };

	export const filaVacia = (filas: FilaLote[] = []): FilaLote => ({
		clave: (filas.at(-1)?.clave ?? -1) + 1,
		insumo_id: '',
		presentacion_id: '',
		cantidad: ''
	});
	export const cantidadFila = (fila: FilaLote) => Number(fila.cantidad.replace(',', '.'));
	export const filasValidas = (filas: FilaLote[]) =>
		filas.filter((fila) => fila.insumo_id && cantidadFila(fila) > 0);
	export const opcionesEmpleados = (empleados: EmpleadoLote[]) =>
		empleados.map((empleado) => ({
			value: String(empleado.id),
			label: [empleado.nombre, empleado.apellido].filter(Boolean).join(' ')
		}));
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { SearchSelect } from '#lib/ui/index.ts';

	let {
		filas = $bindable(),
		insumos,
		prefijo,
		tituloStock,
		anchoCantidad,
		guardando,
		excede,
		alElegir,
		unidad,
		pie
	}: {
		filas: FilaLote[];
		insumos: InsumoLote[];
		prefijo: string;
		tituloStock: string;
		anchoCantidad: string;
		guardando: boolean;
		excede?: (fila: FilaLote, insumo: InsumoLote) => boolean;
		alElegir?: (fila: FilaLote, valor: string) => void;
		unidad?: Snippet<[FilaLote, InsumoLote]>;
		pie?: Snippet<[FilaLote, InsumoLote]>;
	} = $props();

	const insumoPorId = $derived(new Map(insumos.map((insumo) => [String(insumo.id), insumo])));

	const formatearCantidad = (valor: number) =>
		new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 }).format(valor);

	function opciones(fila: FilaLote) {
		const usados = new Set(filas.filter((otra) => otra !== fila).map((otra) => otra.insumo_id));
		return insumos
			.filter((insumo) => !usados.has(String(insumo.id)))
			.map((insumo) => ({
				value: String(insumo.id),
				label: `${insumo.codigo} - ${insumo.nombre}`
			}));
	}

	function elegir(fila: FilaLote, valor: string) {
		alElegir?.(fila, valor);
		fila.insumo_id = valor;
	}

	function quitar(fila: FilaLote) {
		filas = filas.length > 1 ? filas.filter((otra) => otra !== fila) : [filaVacia(filas)];
	}
</script>

<div class="rounded-box border border-base-300">
	<table class="table table-sm">
		<thead>
			<tr>
				<th>Insumo</th>
				<th class="text-right">{tituloStock}</th>
				<th class={[anchoCantidad, 'text-right']}>Cantidad</th>
				<th class="w-10"></th>
			</tr>
		</thead>
		<tbody>
			{#each filas as fila (fila.clave)}
				{@const insumo = insumoPorId.get(fila.insumo_id)}
				<tr class="relative focus-within:z-50">
					<td class="min-w-48 sm:min-w-72">
						<SearchSelect
							compacto
							label=""
							id={`${prefijo}-insumo-${fila.clave}`}
							placeholder="Buscar insumo..."
							disabled={guardando}
							field={{
								value: () => fila.insumo_id,
								set: (valor: string) => elegir(fila, valor)
							}}
							options={opciones(fila)}
							onChange={(valor: string) => elegir(fila, valor)}
						/>
					</td>
					<td class="text-right whitespace-nowrap text-suave tabular-nums">
						{#if !insumo}
							-
						{:else if insumo.controla_stock === false}
							<span class="text-xs">Sin stock (horas)</span>
						{:else}
							{formatearCantidad(insumo.stock)} {insumo.unidad}
						{/if}
					</td>
					<td>
						<div class="flex items-center justify-end gap-1">
							<input
								class={[
									'input w-24 text-right input-sm',
									insumo && excede?.(fila, insumo) && 'input-error'
								]}
								inputmode="decimal"
								aria-label="Cantidad"
								disabled={guardando}
								bind:value={fila.cantidad}
							/>
							{#if insumo && unidad}
								{@render unidad(fila, insumo)}
							{:else if insumo}
								<span class="text-xs text-suave">{insumo.unidad}</span>
							{/if}
						</div>
						{#if insumo}{@render pie?.(fila, insumo)}{/if}
					</td>
					<td>
						<button
							type="button"
							class="btn btn-square btn-ghost btn-xs"
							aria-label="Quitar insumo"
							disabled={guardando}
							onclick={() => quitar(fila)}
						>
							✕
						</button>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
