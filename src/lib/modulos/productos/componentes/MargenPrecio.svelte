<script lang="ts">
	import type { RemoteFormField } from '$app/server';
	import { FormFieldWrapper } from '#lib/ui/index.ts';
	import {
		MARGEN_MAX_PORCENTAJE,
		calcularMargenDesdePrecio,
		calcularPrecioVenta,
		formatearMoneda
	} from '#lib/utils/precios.ts';

	let {
		field,
		costo,
		inicial = 0,
		precioLista,
		precioListaInicial = null,
		sugerido = null
	}: {
		field: RemoteFormField<number>;
		costo: number;
		inicial?: number;
		precioLista?: RemoteFormField<number>;
		precioListaInicial?: number | null;
		sugerido?: number | null;
	} = $props();

	let editandoPrecio = $state(false);
	let precioTexto = $state('');

	const sinReceta = $derived(costo <= 0);
	const margen = $derived(Number(field.value() ?? inicial) || 0);
	const margenValido = $derived(margen >= 0 && margen <= MARGEN_MAX_PORCENTAJE);
	const precio = $derived(margenValido ? calcularPrecioVenta(costo, margen) : null);
	const precioTipeado = $derived(Number(precioTexto.replace(',', '.')));
	const precioManual = $derived(precioLista?.value() ?? precioListaInicial ?? undefined);
	const aviso = $derived.by(() => {
		if (sinReceta) return precioLista ? undefined : 'Cargá la receta para calcular el precio';
		if (editandoPrecio && precioTexto && precioTipeado <= costo) {
			return 'El precio debe ser mayor al costo';
		}
		if (!margenValido) return `El margen debe estar entre 0 y ${MARGEN_MAX_PORCENTAJE}%`;
		return undefined;
	});

	function alEscribirPrecio(texto: string) {
		precioTexto = texto;
		const nuevo = calcularMargenDesdePrecio(costo, precioTipeado);
		if (nuevo !== null) field.set(nuevo);
	}
</script>

{#if sinReceta && precioLista}
	<FormFieldWrapper
		label="Precio de lista (US$)"
		id="precio_lista"
		ayuda={precioManual ? 'Precio fijo: el producto no tiene receta' : undefined}
	>
		<input
			id="precio_lista"
			class="input text-right font-semibold input-sm"
			min="0.01"
			step="0.01"
			{...precioLista.as('number', precioListaInicial ?? undefined)}
		/>
		{#if sugerido && sugerido !== precioManual}
			<button
				type="button"
				class="link self-end text-xs link-primary"
				onclick={() => precioLista.set(sugerido)}
			>
				Usar la última venta ({formatearMoneda(sugerido)})
			</button>
		{/if}
	</FormFieldWrapper>
{:else}
	<FormFieldWrapper label="Precio de lista (US$)" id="precio_lista" error={aviso}>
		<input
			id="precio_lista"
			class="input text-right font-semibold input-sm"
			type="number"
			min="0"
			step="0.01"
			disabled={sinReceta}
			value={editandoPrecio ? precioTexto : (precio ?? '')}
			onfocus={() => {
				editandoPrecio = true;
				precioTexto = precio === null ? '' : String(precio);
			}}
			oninput={(event) => alEscribirPrecio(event.currentTarget.value)}
			onblur={() => (editandoPrecio = false)}
		/>
	</FormFieldWrapper>
{/if}
<FormFieldWrapper label="Margen (%)" id="margen_porcentaje">
	<input
		id="margen_porcentaje"
		class="input text-right input-sm"
		min="0"
		max={MARGEN_MAX_PORCENTAJE}
		step="0.0001"
		{...field.as('number', inicial)}
	/>
</FormFieldWrapper>
