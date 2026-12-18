<script lang="ts">
	import { Can } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import {
		getCondicionesPorDefecto,
		guardarCondicionesPorDefecto
	} from '#lib/modulos/cotizaciones/cotizaciones.remote.ts';
	import { formatearDosDecimales } from '#lib/utils/precios.ts';
	import { SIMBOLO_MONEDA, type Moneda } from '#lib/utils/moneda.ts';

	type Props = {
		moneda?: Moneda;
		bloqueada: boolean;
		guardando: boolean;
		validezDias: number;
		totalFinal: number;
		precioTotalIngresado: string | null;
		totalValido: boolean;
		incluirIva: boolean;
		descuentoGlobal: number;
		cubreCostos: boolean;
		condicionesPago: string;
		onCambiarValidez: (dias: number) => void;
		onCambiarIva: (incluir: boolean) => void;
		onCambiarDescuento: (porcentaje: number) => void;
		onActualizarTotal: (valor: string) => void;
		onFinalizarEdicionTotal: () => void;
		onCambiarCondiciones: (condiciones: string) => void;
		onGuardar: () => void;
	};

	let {
		moneda = 'USD',
		bloqueada,
		guardando,
		validezDias,
		totalFinal,
		precioTotalIngresado,
		totalValido,
		incluirIva,
		descuentoGlobal,
		cubreCostos,
		condicionesPago,
		onCambiarValidez,
		onCambiarIva,
		onCambiarDescuento,
		onActualizarTotal,
		onFinalizarEdicionTotal,
		onCambiarCondiciones,
		onGuardar
	}: Props = $props();

	const porDefecto = $derived(await getCondicionesPorDefecto());
	const texto = $derived(condicionesPago.trim());
	let guardandoPorDefecto = $state(false);

	async function guardarPorDefecto() {
		guardandoPorDefecto = true;
		try {
			await guardarCondicionesPorDefecto(texto);
			toast.success('Las próximas cotizaciones van a usar estas condiciones');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudieron guardar las condiciones'));
		} finally {
			guardandoPorDefecto = false;
		}
	}
</script>

<div class="flex flex-wrap items-center justify-end gap-4">
	<label class="flex items-center gap-2 text-sm">
		Validez (días)
		<input
			class="input w-12 input-sm"
			type="number"
			min="1"
			value={validezDias}
			oninput={(event) => onCambiarValidez(Number(event.currentTarget.value) || 1)}
		/>
	</label>
	<label class="label cursor-pointer gap-2 text-sm">
		Agregar IVA 21%

		<input
			class="checkbox checkbox-sm"
			type="checkbox"
			checked={incluirIva}
			disabled={bloqueada}
			onchange={(event) => onCambiarIva(event.currentTarget.checked)}
		/>
	</label>
	<Can modulo="cotizaciones" accion="edit">
		<label for="descuento-global" class="flex items-center gap-2 text-sm">
			Descuento general (%)
			<input
				id="descuento-global"
				class="input w-12 text-right input-sm"
				type="number"
				min="0"
				max="99.99"
				step="0.01"
				disabled={bloqueada}
				value={descuentoGlobal}
				oninput={(event) =>
					onCambiarDescuento(Math.min(Math.max(Number(event.currentTarget.value) || 0, 0), 99.99))}
			/>
		</label>
	</Can>
	<div class="flex items-center gap-2">
		<label class="flex items-center gap-2 text-sm font-semibold">
			<span>Total final ({SIMBOLO_MONEDA[moneda]})</span>
			<input
				class="input w-40 text-right text-lg font-bold input-sm"
				type="text"
				inputmode="decimal"
				aria-label="Precio final de la cotización"
				class:input-error={!totalValido || !cubreCostos}
				value={precioTotalIngresado ?? formatearDosDecimales(totalFinal)}
				disabled={bloqueada}
				oninput={(event) => onActualizarTotal(event.currentTarget.value)}
				onblur={onFinalizarEdicionTotal}
			/>
		</label>
		{#if !totalValido}
			<span class="text-sm text-error">Ingresá un total válido</span>
		{/if}
		<button
			class="btn btn-primary btn-sm"
			disabled={bloqueada || guardando}
			title={!cubreCostos ? 'El neto debe cubrir el costo de los materiales' : undefined}
			onclick={onGuardar}
		>
			{guardando ? 'Guardando...' : bloqueada ? 'Convertida en pedido' : 'Guardar cotización'}
		</button>
	</div>
</div>
<div class="fieldset w-full">
	<label class="fieldset-legend" for="condiciones-pago">Condiciones de pago</label>
	<textarea
		id="condiciones-pago"
		class="textarea field-sizing-content max-h-80 min-h-24 w-full text-base"
		rows="3"
		maxlength="1000"
		disabled={bloqueada}
		value={condicionesPago}
		oninput={(event) => onCambiarCondiciones(event.currentTarget.value)}
		placeholder={porDefecto}></textarea>
	{#if !bloqueada}
		<div class="flex flex-wrap items-center gap-2 text-xs">
			{#if texto && texto === porDefecto}
				<span class="text-suave">Son las condiciones predeterminadas.</span>
			{:else}
				{#if texto}
					<button
						type="button"
						class="btn btn-ghost btn-xs"
						disabled={guardandoPorDefecto}
						onclick={guardarPorDefecto}
					>
						Guardar como predeterminadas
					</button>
				{/if}
				<button
					type="button"
					class="btn btn-ghost btn-xs"
					onclick={() => onCambiarCondiciones(porDefecto)}
				>
					Usar predeterminadas
				</button>
			{/if}
		</div>
	{/if}
</div>
