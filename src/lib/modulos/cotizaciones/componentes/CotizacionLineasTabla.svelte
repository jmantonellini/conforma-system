<script lang="ts">
	import CotizacionLineaFila from '#lib/modulos/cotizaciones/componentes/CotizacionLineaFila.svelte';
	import type {
		AccionesLinea,
		InsumoOpcion,
		LineaEdicion,
		ProductoOpcion
	} from '#lib/modulos/cotizaciones/tipos.ts';
	import { formatearDosDecimales, formatearMoneda } from '#lib/utils/precios.ts';
	import type { Moneda } from '#lib/utils/moneda.ts';

	type Props = {
		lineas: LineaEdicion[];
		bloqueada: boolean;
		moneda?: Moneda;
		productos: ProductoOpcion[];
		insumos: InsumoOpcion[];
		descuentoGlobal: number;
		totalBase: number;
		importeDescuento: number;
		incluirIva: boolean;
		importeIva: number;
		acciones: AccionesLinea;
	};

	let {
		lineas,
		bloqueada,
		moneda = 'USD',
		productos,
		insumos,
		descuentoGlobal,
		totalBase,
		importeDescuento,
		incluirIva,
		importeIva,
		acciones
	}: Props = $props();
</script>

<div class="overflow-x-auto rounded-box border border-base-300">
	<table class="table min-w-280 table-sm">
		<thead>
			<tr>
				<th>Artículo / concepto</th>
				<th class="w-28 text-right">Cantidad</th>
				<th class="w-32 text-right">Costo unit.</th>
				<th class="w-28 text-right">Margen</th>
				<th class="w-36 text-right">Precio unit.</th>
				<th class="w-40 text-right">Subtotal</th>
				<th class="w-10 text-center">Visible</th>
				<th class="w-12"></th>
			</tr>
		</thead>
		<tbody>
			{#each lineas as linea (linea.idx)}
				<CotizacionLineaFila
					{linea}
					{bloqueada}
					{moneda}
					cantidadLineas={lineas.length}
					{productos}
					{insumos}
					{acciones}
				/>
			{/each}
			{#if descuentoGlobal > 0}
				<tr>
					<td colspan="5" class="text-right font-semibold">Subtotal</td>
					<td class="text-right font-semibold whitespace-nowrap tabular-nums">
						{formatearMoneda(totalBase, moneda)}
					</td>
					<td colspan="2"></td>
				</tr>
				<tr>
					<td colspan="5" class="text-right font-semibold">
						Descuento general ({formatearDosDecimales(descuentoGlobal)}%)
					</td>
					<td class="text-right font-semibold whitespace-nowrap tabular-nums">
						-{formatearMoneda(importeDescuento, moneda)}
					</td>
					<td colspan="2"></td>
				</tr>
			{/if}
			{#if incluirIva}
				<tr>
					<td colspan="5" class="text-right font-semibold">IVA (21%)</td>
					<td class="text-right font-semibold whitespace-nowrap tabular-nums">
						{formatearMoneda(importeIva, moneda)}
					</td>
					<td colspan="2"></td>
				</tr>
			{/if}
		</tbody>
	</table>
</div>
