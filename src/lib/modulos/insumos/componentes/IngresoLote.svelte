<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { FormSelect, FormTexto, SearchSelect } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { registrarLoteIngreso } from '#lib/modulos/insumos/insumos.remote.ts';
	import { getPresentaciones } from '#lib/modulos/insumos/presentaciones.remote.ts';
	import { textoEquivalencia } from '#lib/modulos/insumos/presentaciones.ts';
	import { getDepositosOpciones } from '#lib/modulos/insumos/depositos.remote.ts';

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
		onRegistrado
	}: {
		insumos: InsumoLote[];
		empleados: EmpleadoLote[];
		onRegistrado?: () => void;
	} = $props();

	const depositos = $derived(await getDepositosOpciones());
	const presentaciones = $derived((await getPresentaciones()).filter((p) => p.activo));

	let filas = $state<FilaLote[]>([filaVacia()]);
	let empleadoId = $state(untrack(() => String(page.data.user?.empleado_id ?? '')));
	let depositoId = $state('');
	let motivo = $state('');
	let guardando = $state(false);

	const deposito = $derived(
		depositoId || String(depositos.find((opcion) => opcion.predeterminado)?.id ?? '')
	);
	const conStock = $derived(insumos.filter((insumo) => insumo.controla_stock !== false));
	const validas = $derived(filasValidas(filas));

	const presentacionesDe = (fila: FilaLote) =>
		presentaciones.filter((p) => String(p.insumo_id) === fila.insumo_id);

	function alElegir(fila: FilaLote, valor: string) {
		if (fila.insumo_id !== valor) fila.presentacion_id = '';
		if (valor && filas.at(-1) === fila) filas = [...filas, filaVacia(filas)];
	}

	async function registrar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando || !validas.length || !empleadoId || !motivo.trim()) return;
		await intentar(
			{ error: 'No se pudo registrar el ingreso', pendiente: (activo) => (guardando = activo) },
			async () => {
				const resultado = await registrarLoteIngreso({
					empleado_id: Number(empleadoId),
					deposito_id: deposito ? Number(deposito) : undefined,
					motivo: motivo.trim(),
					items: validas.map((fila) => ({
						insumo_id: Number(fila.insumo_id),
						presentacion_id: Number(fila.presentacion_id) || undefined,
						cantidad: cantidadFila(fila)
					}))
				});
				toast.success(`Ingreso registrado: ${resultado.cantidad} insumo(s)`);
				filas = [filaVacia(filas)];
				motivo = '';
				onRegistrado?.();
			}
		);
	}
</script>

<form class="flex flex-col gap-4" onsubmit={registrar}>
	<div class={['grid gap-4', depositos.length > 1 ? 'md:grid-cols-3' : 'md:grid-cols-2']}>
		<SearchSelect
			label="Recibido por"
			id="ingreso-empleado"
			placeholder="Buscar empleado..."
			required
			disabled={guardando}
			field={{ value: () => empleadoId, set: (valor: string) => (empleadoId = valor) }}
			options={opcionesEmpleados(empleados)}
			onChange={(valor: string) => (empleadoId = valor)}
		/>
		{#if depositos.length > 1}
			<FormSelect
				label="Depósito"
				id="ingreso-deposito"
				value={deposito}
				onchange={(event) => (depositoId = event.currentTarget.value)}
				lista={depositos}
			/>
		{/if}
		<FormTexto
			label="Origen / remito"
			id="ingreso-motivo"
			maxlength={500}
			placeholder="Ej.: Proveedor X, remito 0001-123"
			bind:value={motivo}
			asterisco
		/>
	</div>

	<TablaLote
		bind:filas
		insumos={conStock}
		prefijo="ingreso"
		tituloStock="Stock actual"
		anchoCantidad="w-56"
		{guardando}
		{alElegir}
	>
		{#snippet unidad(fila, insumo)}
			{@const suyas = presentacionesDe(fila)}
			{#if suyas.length}
				<select
					class="select w-32 select-sm"
					aria-label="Presentación"
					disabled={guardando}
					bind:value={fila.presentacion_id}
				>
					<option value="">{insumo.unidad}</option>
					{#each suyas as opcion (opcion.id)}
						<option value={String(opcion.id)}>{opcion.nombre}</option>
					{/each}
				</select>
			{:else}
				<span class="text-xs text-suave">{insumo.unidad}</span>
			{/if}
		{/snippet}
		{#snippet pie(fila, insumo)}
			{@const presentacion = presentacionesDe(fila).find(
				(p) => String(p.id) === fila.presentacion_id
			)}
			{#if presentacion && cantidadFila(fila) > 0}
				<p class="secundario mt-1 text-right tabular-nums">
					{textoEquivalencia(cantidadFila(fila), presentacion.factor, insumo.unidad)}
				</p>
			{/if}
		{/snippet}
	</TablaLote>

	<div class="flex justify-end">
		<button
			class="btn btn-primary btn-sm"
			type="submit"
			disabled={guardando || !validas.length || !empleadoId || !motivo.trim()}
		>
			{guardando
				? 'Registrando...'
				: `Registrar ingreso${validas.length ? ` · ${validas.length} insumo(s)` : ''}`}
		</button>
	</div>
</form>
