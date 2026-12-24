<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { FormFieldWrapper, SearchSelect } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { registrarLoteIngreso } from '#lib/modulos/insumos/insumos.remote.ts';
	import { getPresentaciones } from '#lib/modulos/insumos/presentaciones.remote.ts';
	import { textoEquivalencia } from '#lib/modulos/insumos/presentaciones.ts';
	import { getDepositosOpciones } from '#lib/modulos/insumos/depositos.remote.ts';

	type InsumoOpcion = {
		id: number;
		codigo: string;
		nombre: string;
		unidad: string;
		stock: number;
		controla_stock?: boolean;
	};
	type Fila = { clave: number; insumo_id: string; presentacion_id: string; cantidad: string };

	let {
		insumos,
		empleados,
		onRegistrado
	}: {
		insumos: InsumoOpcion[];
		empleados: { id: number; nombre: string; apellido: string | null }[];
		onRegistrado?: () => void;
	} = $props();

	const depositos = $derived(await getDepositosOpciones());
	const presentaciones = $derived((await getPresentaciones()).filter((p) => p.activo));

	let siguiente = 0;
	const filaVacia = (): Fila => ({
		clave: siguiente++,
		insumo_id: '',
		presentacion_id: '',
		cantidad: ''
	});

	let filas = $state<Fila[]>([filaVacia()]);
	let empleadoId = $state(untrack(() => String(page.data.user?.empleado_id ?? '')));
	let depositoId = $state('');
	let motivo = $state('');
	let guardando = $state(false);

	const deposito = $derived(
		depositoId || String(depositos.find((opcion) => opcion.predeterminado)?.id ?? '')
	);
	const conStock = $derived(insumos.filter((insumo) => insumo.controla_stock !== false));
	const insumoPorId = $derived(new Map(conStock.map((insumo) => [String(insumo.id), insumo])));
	const opcionesEmpleados = $derived(
		empleados.map((empleado) => ({
			value: String(empleado.id),
			label: [empleado.nombre, empleado.apellido].filter(Boolean).join(' ')
		}))
	);
	const numero = (texto: string) => Number(texto.replace(',', '.'));
	const validas = $derived(filas.filter((fila) => fila.insumo_id && numero(fila.cantidad) > 0));

	const formatearCantidad = (valor: number) =>
		new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 }).format(valor);

	function opciones(fila: Fila) {
		const usados = new Set(filas.filter((otra) => otra !== fila).map((otra) => otra.insumo_id));
		return conStock
			.filter((insumo) => !usados.has(String(insumo.id)))
			.map((insumo) => ({
				value: String(insumo.id),
				label: `${insumo.codigo} - ${insumo.nombre}`
			}));
	}

	function elegir(fila: Fila, valor: string) {
		if (fila.insumo_id !== valor) fila.presentacion_id = '';
		fila.insumo_id = valor;
		if (valor && filas.at(-1) === fila) filas = [...filas, filaVacia()];
	}

	function quitar(fila: Fila) {
		filas = filas.length > 1 ? filas.filter((otra) => otra !== fila) : [filaVacia()];
	}

	async function registrar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando || !validas.length || !empleadoId || !motivo.trim()) return;
		guardando = true;
		try {
			const resultado = await registrarLoteIngreso({
				empleado_id: Number(empleadoId),
				deposito_id: deposito ? Number(deposito) : undefined,
				motivo: motivo.trim(),
				items: validas.map((fila) => ({
					insumo_id: Number(fila.insumo_id),
					presentacion_id: Number(fila.presentacion_id) || undefined,
					cantidad: numero(fila.cantidad)
				}))
			});
			toast.success(`Ingreso registrado: ${resultado.cantidad} insumo(s)`);
			filas = [filaVacia()];
			motivo = '';
			onRegistrado?.();
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo registrar el ingreso'));
		} finally {
			guardando = false;
		}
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
			options={opcionesEmpleados}
			onChange={(valor: string) => (empleadoId = valor)}
		/>
		{#if depositos.length > 1}
			<FormFieldWrapper label="Depósito" id="ingreso-deposito">
				<select
					id="ingreso-deposito"
					class="select w-full"
					value={deposito}
					onchange={(event) => (depositoId = event.currentTarget.value)}
				>
					{#each depositos as opcion (opcion.id)}
						<option value={String(opcion.id)}>{opcion.nombre}</option>
					{/each}
				</select>
			</FormFieldWrapper>
		{/if}
		<FormFieldWrapper label="Origen / remito" id="ingreso-motivo" required>
			<input
				id="ingreso-motivo"
				class="input w-full"
				maxlength="500"
				placeholder="Ej.: Proveedor X, remito 0001-123"
				bind:value={motivo}
			/>
		</FormFieldWrapper>
	</div>

	<div class="rounded-box border border-base-300">
		<table class="table table-sm">
			<thead>
				<tr>
					<th>Insumo</th>
					<th class="text-right">Stock actual</th>
					<th class="w-56 text-right">Cantidad</th>
					<th class="w-10"></th>
				</tr>
			</thead>
			<tbody>
				{#each filas as fila (fila.clave)}
					{@const insumo = insumoPorId.get(fila.insumo_id)}
					{@const suyas = presentaciones.filter((p) => String(p.insumo_id) === fila.insumo_id)}
					{@const presentacion = suyas.find((p) => String(p.id) === fila.presentacion_id)}
					<tr class="relative focus-within:z-50">
						<td class="min-w-48 sm:min-w-72">
							<SearchSelect
								compacto
								label=""
								id={`ingreso-insumo-${fila.clave}`}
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
							{insumo ? `${formatearCantidad(insumo.stock)} ${insumo.unidad}` : '-'}
						</td>
						<td>
							<div class="flex items-center justify-end gap-1">
								<input
									class="input w-24 text-right input-sm"
									inputmode="decimal"
									aria-label="Cantidad"
									disabled={guardando}
									bind:value={fila.cantidad}
								/>
								{#if insumo && suyas.length}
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
								{:else if insumo}
									<span class="text-xs text-suave">{insumo.unidad}</span>
								{/if}
							</div>
							{#if insumo && presentacion && numero(fila.cantidad) > 0}
								<p class="secundario mt-1 text-right tabular-nums">
									{textoEquivalencia(numero(fila.cantidad), presentacion.factor, insumo.unidad)}
								</p>
							{/if}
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
