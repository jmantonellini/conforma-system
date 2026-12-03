<script lang="ts">
	import { resolve } from '$app/paths';
	import { Can, Icono, Listado, parametro } from '$lib/ui';
	import { getOrdenesPago } from '$lib/modulos/finanzas/pagos.remote';
	import { ETIQUETA_MEDIO_PAGO, type TipoMedioPago } from '$lib/modulos/finanzas/tipos';
	import { formatearFecha } from '$lib/utils/fechas';
	import { formatearMoneda } from '$lib/utils/precios';

	const pagina = $derived(Number(parametro('page', '1')) || 1);
	const ordenes = $derived(await getOrdenesPago({ busqueda: parametro('search'), pagina }));
	type Orden = (typeof ordenes.data)[number];

	const medios = (orden: Orden) =>
		orden.medios
			.filter((tipo) => tipo !== 'retencion')
			.map((tipo) => ETIQUETA_MEDIO_PAGO[tipo as TipoMedioPago])
			.join(' · ');
</script>

<Listado
	titulo="Pagos a proveedores"
	datos={ordenes.data}
	total={ordenes.total}
	pagina={ordenes.pagina}
	paginas={ordenes.paginas}
	buscar="Buscar proveedor o número"
	vacio="Todavía no hay órdenes de pago"
>
	{#snippet acciones()}
		<Can modulo="finanzas" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('/finanzas/pagos/nueva')}>
				<Icono nombre="mas_simple" /> Nueva orden de pago
			</a>
		</Can>
	{/snippet}
	{#snippet header()}
		<th>Orden</th>
		<th>Fecha</th>
		<th>Proveedor</th>
		<th>Medios</th>
		<th class="text-right">Retención</th>
		<th class="text-right">Total</th>
	{/snippet}
	{#snippet row(orden: Orden)}
		<td>
			<a class="enlace-fila font-mono" href={resolve(`/finanzas/pagos/${orden.id}`)}>
				{orden.codigo}
			</a>
		</td>
		<td class="whitespace-nowrap text-base-content/70">{formatearFecha(orden.fecha)}</td>
		<td class="max-w-64 truncate">{orden.proveedor}</td>
		<td class="text-sm text-base-content/70">
			{#if orden.anulado}
				<span class="badge badge-soft badge-sm badge-error">Anulada</span>
			{:else}
				{medios(orden)}
			{/if}
		</td>
		<td class="numero text-base-content/70">
			{orden.retenido ? formatearMoneda(orden.retenido, orden.moneda) : ''}
		</td>
		<td class={['numero font-medium', orden.anulado && 'line-through opacity-50']}>
			{formatearMoneda(orden.total, orden.moneda)}
		</td>
	{/snippet}
	{#snippet tarjeta(orden: Orden)}
		<a class="flex items-start justify-between gap-3" href={resolve(`/finanzas/pagos/${orden.id}`)}>
			<div class="min-w-0">
				<p class="font-mono font-medium">{orden.codigo}</p>
				<p class="truncate text-sm">{orden.proveedor}</p>
				<p class="secundario">{formatearFecha(orden.fecha)} · {medios(orden)}</p>
			</div>
			<p class={['font-semibold tabular-nums', orden.anulado && 'line-through opacity-50']}>
				{formatearMoneda(orden.total, orden.moneda)}
			</p>
		</a>
	{/snippet}
</Listado>
