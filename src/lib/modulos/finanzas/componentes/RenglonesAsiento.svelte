<script lang="ts">
	import { formatearMoneda } from '#lib/utils/precios.ts';

	type Renglon = {
		codigo: string | null;
		nombre: string | null;
		falta?: string;
		debe: number;
		haber: number;
	};
	let { renglones }: { renglones: Renglon[] } = $props();

	const total = (lado: 'debe' | 'haber') => renglones.reduce((s, r) => s + r[lado], 0);
	const moneda = (valor: number) => (valor ? formatearMoneda(valor, 'ARS') : '');
</script>

<div class="overflow-x-auto">
	<table class="table table-sm">
		<thead>
			<tr>
				<th>Cuenta</th>
				<th class="text-right">Debe</th>
				<th class="text-right">Haber</th>
			</tr>
		</thead>
		<tbody>
			{#each renglones as renglon, indice (indice)}
				<tr>
					<td class={[renglon.haber > 0 && 'pl-8']}>
						{#if renglon.codigo}
							{renglon.nombre}
							<span class="ms-1 font-mono text-xs text-suave">{renglon.codigo}</span>
						{:else}
							<span class="text-warning">Sin cuenta: {renglon.falta}</span>
						{/if}
					</td>
					<td class="numero">{moneda(renglon.debe)}</td>
					<td class="numero">{moneda(renglon.haber)}</td>
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				<th>Total</th>
				<th class="numero">{formatearMoneda(total('debe'), 'ARS')}</th>
				<th class="numero">{formatearMoneda(total('haber'), 'ARS')}</th>
			</tr>
		</tfoot>
	</table>
</div>
