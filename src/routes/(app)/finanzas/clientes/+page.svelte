<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { BotonExportar, FiltroOpciones, Listado, deRuta } from '#lib/ui/index.ts';
	import { leerFiltrosClientes } from '#lib/modulos/finanzas/filtros.ts';
	import { getCuentasCorrientes } from '#lib/modulos/finanzas/cobranzas.remote.ts';
	import { haceCuanto } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const filtrosRuta = deRuta('/(app)/finanzas/clientes', () =>
		leerFiltrosClientes(page.url.searchParams)
	);
	const filtrosUrl = $derived(filtrosRuta());
	const filtrado = $derived(!!filtrosUrl.entrega || !!filtrosUrl.antiguedad);
	const cuentas = $derived(await getCuentasCorrientes(filtrosUrl));
	type Fila = (typeof cuentas)[number];

	const totalUsd = $derived(cuentas.reduce((s, c) => s + c.neto.USD, 0));
	const totalArs = $derived(cuentas.reduce((s, c) => s + c.neto.ARS, 0));

	const sinEntregarUsd = $derived(cuentas.reduce((s, c) => s + c.sin_entregar.USD, 0));
	const sinEntregarArs = $derived(cuentas.reduce((s, c) => s + c.sin_entregar.ARS, 0));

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
		<FiltroOpciones
			etiqueta="Entrega"
			clave="entrega"
			multiple={false}
			opciones={[
				{ valor: 'entregado', etiqueta: 'Entregado o facturado' },
				{ valor: 'sin_entregar', etiqueta: 'Sin entregar' }
			]}
		/>
		<FiltroOpciones
			etiqueta="Antigüedad"
			clave="antiguedad"
			multiple={false}
			opciones={['30', '60', '90', '180', '365'].map((dias) => ({
				valor: dias,
				etiqueta: dias === '365' ? 'Más de un año' : `Más de ${dias} días`
			}))}
		/>
	{/snippet}
	{#snippet herramientas()}
		<BotonExportar ruta="/finanzas/clientes/exportar" />
	{/snippet}
	{#snippet resumen()}
		<span>
			{filtrado ? 'Deuda filtrada, sin descontar saldos a favor' : 'Saldo a cobrar'}:
			<strong class="text-base-content tabular-nums">{formatearMoneda(totalUsd, 'USD')}</strong>
			+ <strong class="text-base-content tabular-nums">{formatearMoneda(totalArs, 'ARS')}</strong>
		</span>
		{#if !filtrosUrl.entrega && (sinEntregarUsd || sinEntregarArs)}
			<span>
				Sin entregar:
				<strong class="text-base-content tabular-nums">
					{formatearMoneda(sinEntregarUsd, 'USD')}
				</strong>
				{#if sinEntregarArs}
					+ <strong class="text-base-content tabular-nums">
						{formatearMoneda(sinEntregarArs, 'ARS')}
					</strong>
				{/if}
			</span>
		{/if}
	{/snippet}
	{#snippet header()}
		<th>Cliente</th>
		<th class="text-right">Pendientes</th>
		<th>Más antiguo</th>
		<th class="text-right">Saldo US$</th>
		<th class="text-right">Saldo $</th>
		<th class="text-right">Cheques en cartera</th>
	{/snippet}
	{#snippet row(fila: Fila)}
		<td>
			<a class="enlace-fila" href={resolve(`finanzas/clientes/${fila.contacto_id}`)}>
				{fila.cliente}
			</a>
			{#if fila.rechazados}
				<p class="secundario text-error">
					Cheques rechazados {formatearMoneda(fila.rechazados, 'ARS')}
				</p>
			{/if}
		</td>
		<td class="numero">{fila.pedidos + fila.facturas || ''}</td>
		<td class="whitespace-nowrap text-suave">
			{fila.mas_antiguo ? haceCuanto(fila.mas_antiguo) : ''}
		</td>
		<td class={['numero font-medium', fila.neto.USD < 0 && 'text-success']}>
			{saldo(fila.neto.USD, 'USD')}
			{#if fila.sin_entregar.USD >= 0.01 && !filtrosUrl.entrega}
				<p class="secundario font-normal">
					{formatearMoneda(fila.sin_entregar.USD, 'USD')} sin entregar
				</p>
			{/if}
		</td>
		<td class={['numero font-medium', fila.neto.ARS < 0 && 'text-success']}>
			{saldo(fila.neto.ARS, 'ARS')}
			{#if fila.sin_entregar.ARS >= 0.01 && !filtrosUrl.entrega}
				<p class="secundario font-normal">
					{formatearMoneda(fila.sin_entregar.ARS, 'ARS')} sin entregar
				</p>
			{/if}
		</td>
		<td class="numero text-suave">
			{fila.cheques ? formatearMoneda(fila.cheques, 'ARS') : ''}
		</td>
	{/snippet}
	{#snippet tarjeta(fila: Fila)}
		<a
			class="flex items-start justify-between gap-3"
			href={resolve(`finanzas/clientes/${fila.contacto_id}`)}
		>
			<div class="min-w-0">
				<p class="truncate font-medium">{fila.cliente}</p>
				<p class="secundario">{fila.pedidos + fila.facturas} pendientes</p>
			</div>
			<div class="text-right font-semibold tabular-nums">
				<p>{saldo(fila.neto.USD, 'USD')}</p>
				<p>{saldo(fila.neto.ARS, 'ARS')}</p>
			</div>
		</a>
	{/snippet}
</Listado>
