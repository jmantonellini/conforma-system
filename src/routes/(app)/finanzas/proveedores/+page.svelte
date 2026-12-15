<script lang="ts">
	import { resolve } from '$app/paths';
	import { Listado, parametro, deRuta } from '#lib/ui/index.ts';
	import { getCuentasProveedores } from '#lib/modulos/finanzas/compras.remote.ts';
	import { diasHasta, formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const search = deRuta('/(app)/finanzas/proveedores', () => parametro('search'));
	const cuentas = $derived(await getCuentasProveedores(search()));
	type Fila = (typeof cuentas)[number];

	const totalArs = $derived(cuentas.reduce((s, c) => s + c.saldo.ARS, 0));
	const vencido = $derived(cuentas.reduce((s, c) => s + c.vencido, 0));
	const saldo = (valor: number, moneda: 'USD' | 'ARS') =>
		Math.abs(valor) < 0.01 ? '' : formatearMoneda(valor, moneda);
</script>

<Listado
	titulo="Saldos de proveedores"
	datos={cuentas}
	buscar="Buscar proveedor"
	vacio="No hay deudas ni anticipos con proveedores"
>
	{#snippet acciones()}
		<a class="btn btn-ghost btn-sm" href={resolve('finanzas/retenciones')}>
			Regímenes de retención
		</a>
	{/snippet}
	{#snippet filtros()}
		<p class="text-sm text-suave">
			Deuda total <strong class="tabular-nums">{formatearMoneda(totalArs, 'ARS')}</strong>
			{#if vencido}· <span class="text-error">vencido {formatearMoneda(vencido, 'ARS')}</span>{/if}
		</p>
	{/snippet}
	{#snippet header()}
		<th>Proveedor</th>
		<th class="text-right">Comprobantes</th>
		<th>Próximo vencimiento</th>
		<th class="text-right">Vencido</th>
		<th class="text-right">Saldo $</th>
		<th class="text-right">Saldo US$</th>
	{/snippet}
	{#snippet row(fila: Fila)}
		<td>
			<a class="enlace-fila" href={resolve(`finanzas/proveedores/${fila.proveedor_id}`)}>
				{fila.proveedor}
			</a>
			{#if fila.cuit}
				<p class="secundario font-mono">{fila.cuit}</p>
			{/if}
		</td>
		<td class="numero">{fila.comprobantes || ''}</td>
		<td
			class={[
				'whitespace-nowrap',
				fila.proximo_vencimiento && diasHasta(fila.proximo_vencimiento) < 0
					? 'text-error'
					: 'text-suave'
			]}
		>
			{fila.proximo_vencimiento ? formatearFecha(fila.proximo_vencimiento) : ''}
		</td>
		<td class="numero text-error">
			{fila.vencido ? formatearMoneda(fila.vencido, 'ARS') : ''}
		</td>
		<td class={['numero font-medium', fila.saldo.ARS < 0 && 'text-success']}>
			{saldo(fila.saldo.ARS, 'ARS')}
		</td>
		<td class={['numero font-medium', fila.saldo.USD < 0 && 'text-success']}>
			{saldo(fila.saldo.USD, 'USD')}
		</td>
	{/snippet}
	{#snippet tarjeta(fila: Fila)}
		<a
			class="flex items-start justify-between gap-3"
			href={resolve(`finanzas/proveedores/${fila.proveedor_id}`)}
		>
			<div class="min-w-0">
				<p class="truncate font-medium">{fila.proveedor}</p>
				<p class="secundario">{fila.comprobantes} comprobantes pendientes</p>
			</div>
			<div class="text-right font-semibold tabular-nums">
				<p>{saldo(fila.saldo.ARS, 'ARS')}</p>
				<p>{saldo(fila.saldo.USD, 'USD')}</p>
			</div>
		</a>
	{/snippet}
</Listado>
