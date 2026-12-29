<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { untrack } from 'svelte';
	import { FormSelect, FormTexto, SearchSelect } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { registrarLoteConsumo } from '#lib/modulos/insumos/insumos.remote.ts';

	import TablaLote, {
		cantidadFila,
		filasValidas,
		filaVacia,
		opcionesEmpleados,
		type EmpleadoLote,
		type FilaLote,
		type InsumoLote
	} from './TablaLote.svelte';

	let {
		insumos,
		empleados,
		ordenes = [],
		ordenId = null,
		filasIniciales = [],
		empleadoInicial = '',
		onRegistrado
	}: {
		insumos: InsumoLote[];
		empleados: EmpleadoLote[];
		ordenes?: { id: number; nombre_trabajo: string }[];
		ordenId?: number | null;
		filasIniciales?: { insumo_id: number; cantidad: number }[];
		empleadoInicial?: string;
		onRegistrado?: () => void;
	} = $props();

	const desdeIniciales = () =>
		filasIniciales.map((fila, clave) => ({
			clave,
			presentacion_id: '',
			insumo_id: String(fila.insumo_id),
			cantidad: String(Number(fila.cantidad.toFixed(4)))
		}));

	let filas = $state<FilaLote[]>(
		untrack(() => (filasIniciales.length ? desdeIniciales() : [filaVacia()]))
	);
	let empleadoId = $state(untrack(() => empleadoInicial));
	let ordenSeleccionada = $state('');
	let motivo = $state('');
	let guardando = $state(false);

	const orden = $derived(ordenId ?? (Number(ordenSeleccionada) || null));
	const validas = $derived(filasValidas(filas));
	const faltaMotivo = $derived(!orden && !motivo.trim());

	async function registrar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando || !validas.length || !empleadoId || faltaMotivo) return;
		await intentar(
			{ error: 'No se pudo registrar el consumo', pendiente: (activo) => (guardando = activo) },
			async () => {
				const resultado = await registrarLoteConsumo({
					empleado_id: Number(empleadoId),
					orden_fabricacion_id: orden ?? undefined,
					motivo: motivo.trim() || undefined,
					items: validas.map((fila) => ({
						insumo_id: Number(fila.insumo_id),
						cantidad: cantidadFila(fila)
					}))
				});
				toast.success(`Consumo registrado: ${resultado.cantidad} insumo(s)`);
				filas = [filaVacia(filas)];
				motivo = '';
				onRegistrado?.();
			}
		);
	}
</script>

<form class="flex flex-col gap-4" onsubmit={registrar}>
	<div class="grid gap-4 md:grid-cols-3">
		<SearchSelect
			label="Empleado responsable"
			id="lote-empleado"
			placeholder="Buscar empleado..."
			required
			disabled={guardando}
			field={{ value: () => empleadoId, set: (valor: string) => (empleadoId = valor) }}
			options={opcionesEmpleados(empleados)}
			onChange={(valor: string) => (empleadoId = valor)}
		/>
		{#if ordenId === null && ordenes.length}
			<FormSelect
				label="Orden de fabricación"
				id="lote-orden"
				bind:value={ordenSeleccionada}
				vacia="Sin orden asociada"
			>
				{#each ordenes as opcion (opcion.id)}
					<option value={String(opcion.id)}>OF-{opcion.id} · {opcion.nombre_trabajo}</option>
				{/each}
			</FormSelect>
		{/if}
		<FormTexto
			label="Para qué / motivo"
			id="lote-motivo"
			maxlength={500}
			placeholder={orden ? `Preparación de OF-${orden}` : 'Ej.: reparación de bomba'}
			bind:value={motivo}
			asterisco={!orden}
		/>
	</div>

	<TablaLote
		bind:filas
		{insumos}
		prefijo="lote"
		tituloStock="Disponible"
		anchoCantidad="w-40"
		{guardando}
		excede={(fila, insumo) => insumo.controla_stock !== false && cantidadFila(fila) > insumo.stock}
	/>

	<div class="flex flex-wrap items-center justify-between gap-2">
		<button
			type="button"
			class="btn btn-outline btn-sm"
			disabled={guardando}
			onclick={() => (filas = [...filas, filaVacia(filas)])}
		>
			+ Agregar insumo
		</button>
		<button
			class="btn btn-primary btn-sm"
			type="submit"
			disabled={guardando || !validas.length || !empleadoId || faltaMotivo}
		>
			{guardando
				? 'Registrando...'
				: `Registrar consumo${validas.length ? ` · ${validas.length} insumo(s)` : ''}`}
		</button>
	</div>
</form>
