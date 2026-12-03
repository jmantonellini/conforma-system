<script lang="ts">
	import { resolve } from '$app/paths';
	import { Can, Icono, Listado, parametro } from '$lib/ui';
	import { getRecibos } from '$lib/modulos/finanzas/cobranzas.remote';
	import { ETIQUETA_MEDIO } from '$lib/modulos/finanzas/tipos';
	import { formatearFecha } from '$lib/utils/fechas';
	import { formatearMoneda } from '$lib/utils/precios';

	const pagina = $derived(Number(parametro('page', '1')) || 1);
	const recibos = $derived(await getRecibos({ busqueda: parametro('search'), pagina }));
	type Recibo = (typeof recibos.data)[number];

	const medios = (recibo: Recibo) =>
		recibo.medios.map((tipo) => ETIQUETA_MEDIO[tipo as keyof typeof ETIQUETA_MEDIO]).join(' · ');
</script>

<Listado
	titulo="Cobranzas"
	datos={recibos.data}
	total={recibos.total}
	pagina={recibos.pagina}
	paginas={recibos.paginas}
	buscar="Buscar cliente, número o comprobante"
	vacio="Todavía no hay recibos"
>
	{#snippet acciones()}
		<Can modulo="finanzas" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('/finanzas/cobranzas/nuevo')}>
				<Icono nombre="mas_simple" /> Nuevo recibo
			</a>
		</Can>
	{/snippet}
	{#snippet header()}
		<th>Recibo</th>
		<th>Fecha</th>
		<th>Cliente</th>
		<th>Medios</th>
		<th class="text-right">Total</th>
		<th class="text-right">A cuenta</th>
	{/snippet}
	{#snippet row(recibo: Recibo)}
		<td>
			<a class="enlace-fila font-mono" href={resolve(`/finanzas/cobranzas/${recibo.id}`)}>
				{recibo.codigo}
			</a>
			{#if recibo.comprobante_externo}
				<p class="secundario font-mono">{recibo.comprobante_externo}</p>
			{/if}
		</td>
		<td class="whitespace-nowrap text-base-content/70">{formatearFecha(recibo.fecha)}</td>
		<td class="max-w-64 truncate">{recibo.cliente}</td>
		<td class="text-sm text-base-content/70">
			{#if recibo.anulado}
				<span class="badge badge-soft badge-sm badge-error">Anulado</span>
			{:else}
				{medios(recibo)}
			{/if}
		</td>
		<td class={['numero font-medium', recibo.anulado && 'line-through opacity-50']}>
			{formatearMoneda(recibo.total, recibo.moneda)}
		</td>
		<td class="numero text-base-content/70">
			{#if !recibo.anulado && recibo.total - recibo.imputado > 0.009}
				{formatearMoneda(recibo.total - recibo.imputado, recibo.moneda)}
			{/if}
		</td>
	{/snippet}
	{#snippet tarjeta(recibo: Recibo)}
		<a
			class="flex items-start justify-between gap-3"
			href={resolve(`/finanzas/cobranzas/${recibo.id}`)}
		>
			<div class="min-w-0">
				<p class="font-mono font-medium">{recibo.codigo}</p>
				<p class="truncate text-sm">{recibo.cliente}</p>
				<p class="secundario">{formatearFecha(recibo.fecha)} · {medios(recibo)}</p>
			</div>
			<p class={['font-semibold tabular-nums', recibo.anulado && 'line-through opacity-50']}>
				{formatearMoneda(recibo.total, recibo.moneda)}
			</p>
		</a>
	{/snippet}
</Listado>
