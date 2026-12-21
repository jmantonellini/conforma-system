<script lang="ts">
	import { FormFieldWrapper, Icono } from '#lib/ui/index.ts';
	import { SIMBOLO_MONEDA, type Moneda } from '#lib/utils/moneda.ts';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal,
		redondearPrecio
	} from '#lib/utils/precios.ts';
	import SelectorCuentaContable from './SelectorCuentaContable.svelte';

	type Fila = { clave: number; cuenta: number | null; importe: string };

	let {
		neto,
		moneda,
		iniciales = [],
		sugerida = null
	}: {
		neto: number;
		moneda: Moneda;
		iniciales?: { cuenta_id: number; importe: number }[];
		sugerida?: number | null;
	} = $props();

	let clave = 0;
	const nueva = (cuenta: number | null = null, importe = ''): Fila => ({
		clave: clave++,
		cuenta,
		importe
	});
	const deIniciales = () =>
		iniciales.map((i) => nueva(i.cuenta_id, formatearDosDecimales(i.importe)));

	let filas = $state<Fila[]>(deIniciales());
	const propuesta = nueva();
	const visibles = $derived<Fila[]>(
		filas.length ? filas : [{ ...propuesta, cuenta: sugerida ?? null }]
	);
	const dividido = $derived(visibles.length > 1);
	const repartido = $derived(
		redondearPrecio(visibles.reduce((s, f) => s + (parsearNumeroDecimal(f.importe) ?? 0), 0))
	);
	const resto = $derived(redondearPrecio(neto - repartido));

	function elegir(fila: Fila, cuenta: number | null) {
		if (!filas.length) filas = [{ ...fila, cuenta }];
		else filas = filas.map((f) => (f.clave === fila.clave ? { ...f, cuenta } : f));
	}

	function dividir() {
		const actuales = visibles.map((f) =>
			dividido ? f : { ...f, importe: formatearDosDecimales(neto) }
		);
		filas = [...actuales, nueva(null, dividido && resto > 0 ? formatearDosDecimales(resto) : '')];
	}

	const quitar = (fila: Fila) => (filas = filas.filter((f) => f.clave !== fila.clave));

	export function leer(): { cuenta_id: number; importe: number }[] {
		if (neto <= 0) return [];
		if (visibles.some((f) => !f.cuenta)) throw new Error('Elegí la cuenta contable');
		if (dividido && Math.abs(resto) > 0.009) {
			throw new Error('Las cuentas contables tienen que sumar el neto del comprobante');
		}
		return visibles.map((f) => ({
			cuenta_id: f.cuenta!,
			importe: dividido ? (parsearNumeroDecimal(f.importe) ?? 0) : neto
		}));
	}
</script>

<div class="flex flex-col gap-grupo">
	{#each visibles as fila, indice (fila.clave)}
		<div class="flex items-end gap-grupo">
			<div class="min-w-0 flex-1">
				<SelectorCuentaContable
					id={`compra-cuenta-${indice}`}
					label={indice ? `Cuenta contable ${indice + 1}` : 'Cuenta contable'}
					bind:valor={() => fila.cuenta, (cuenta) => elegir(fila, cuenta)}
				/>
			</div>
			{#if dividido}
				<div class="w-36">
					<FormFieldWrapper
						label={`Importe (${SIMBOLO_MONEDA[moneda]})`}
						id={`compra-cuenta-importe-${indice}`}
					>
						<input
							id={`compra-cuenta-importe-${indice}`}
							class="numero input"
							inputmode="decimal"
							bind:value={
								() => fila.importe,
								(importe) =>
									(filas = filas.map((f) => (f.clave === fila.clave ? { ...f, importe } : f)))
							}
						/>
					</FormFieldWrapper>
				</div>
				<button
					type="button"
					class="btn btn-square btn-ghost"
					aria-label="Quitar cuenta"
					onclick={() => quitar(fila)}
				>
					<Icono nombre="cerrar" />
				</button>
			{/if}
		</div>
	{/each}
	<div class="flex flex-wrap items-center justify-between gap-grupo text-sm">
		<button type="button" class="btn btn-ghost btn-sm" onclick={dividir}>
			<Icono nombre="mas_simple" />
			{dividido ? 'Agregar otra cuenta' : 'Dividir en varias cuentas'}
		</button>
		{#if dividido && Math.abs(resto) > 0.009}
			<span class="text-warning">
				{resto > 0 ? 'Falta repartir' : 'Te pasaste por'}
				{formatearMoneda(Math.abs(resto), moneda)}
			</span>
		{/if}
	</div>
</div>
