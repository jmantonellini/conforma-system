<script lang="ts">
	import { resolve } from '$app/paths';
	import { Listado, parametro } from '$lib/ui';
	import { getCuentasCorrientes } from '$lib/modulos/finanzas/cobranzas.remote';
	import { haceCuanto } from '$lib/utils/fechas';
	import { formatearMoneda } from '$lib/utils/precios';

	const cuentas = $derived(await getCuentasCorrientes({ busqueda: parametro('search') }));
	type Fila = (typeof cuentas)[number];

	const totalUsd = $derived(cuentas.reduce((s, c) => s + c.neto.USD, 0));
	const totalArs = $derived(cuentas.reduce((s, c) => s + c.neto.ARS, 0));

	const saldo = (valor: number, moneda: 'USD' | 'ARS') =>
		Math.abs(valor) < 0.01 ? '' : formatearMoneda(valor, moneda);
</script>

<Listado
	titulo="Cuentas corrientes"
	datos={cuentas}
	buscar="Buscar cliente"
	vacio="Ningún cliente tiene saldo pendiente ni a favor"
>
	{#snippet filtros()}
		<p class="text-sm text-base-content/70">
			Saldo total a cobrar:
			<strong class="tabular-nums">{formatearMoneda(totalUsd, 'USD')}</strong>
			{#if Math.abs(totalArs) >= 0.01}
				+ <strong class="tabular-nums">{formatearMoneda(totalArs, 'ARS')}</strong>
			{/if}
		</p>
	{/snippet}
	{#snippet header()}
		<th>Cliente</th>
		<th class="text-right">Pedidos</th>
		<th>Más antiguo</th>
		<th class="text-right">Saldo US$</th>
		<th class="text-right">Saldo $</th>
		<th class="text-right">Cheques en cartera</th>
	{/snippet}
	{#snippet row(fila: Fila)}
		<td>
			<a class="enlace-fila" href={resolve(`/finanzas/clientes/${fila.contacto_id}`)}>
				{fila.cliente}
			</a>
			{#if fila.rechazados}
				<p class="secundario text-error">
					Cheques rechazados {formatearMoneda(fila.rechazados, 'ARS')}
				</p>
			{/if}
		</td>
		<td class="numero">{fila.pedidos || ''}</td>
		<td class="whitespace-nowrap text-base-content/70">
			{fila.mas_antiguo ? haceCuanto(fila.mas_antiguo) : ''}
		</td>
		<td class={['numero font-medium', fila.neto.USD < 0 && 'text-success']}>
			{saldo(fila.neto.USD, 'USD')}
		</td>
		<td class={['numero font-medium', fila.neto.ARS < 0 && 'text-success']}>
			{saldo(fila.neto.ARS, 'ARS')}
		</td>
		<td class="numero text-base-content/70">
			{fila.cheques ? formatearMoneda(fila.cheques, 'ARS') : ''}
		</td>
	{/snippet}
	{#snippet tarjeta(fila: Fila)}
		<a
			class="flex items-start justify-between gap-3"
			href={resolve(`/finanzas/clientes/${fila.contacto_id}`)}
		>
			<div class="min-w-0">
				<p class="truncate font-medium">{fila.cliente}</p>
				<p class="secundario">{fila.pedidos} pedidos con saldo</p>
			</div>
			<div class="text-right font-semibold tabular-nums">
				<p>{saldo(fila.neto.USD, 'USD')}</p>
				<p>{saldo(fila.neto.ARS, 'ARS')}</p>
			</div>
		</a>
	{/snippet}
</Listado>
