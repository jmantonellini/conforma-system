<script lang="ts">
	import { resolve } from '$app/paths';
	import { Can, Icono, Listado, filtrar, parametro } from '$lib/ui';
	import { getComprobantes } from '$lib/modulos/finanzas/compras.remote';
	import { ETIQUETA_CATEGORIA, esNotaCredito } from '$lib/modulos/finanzas/tipos';
	import { diasHasta, formatearFecha } from '$lib/utils/fechas';
	import { formatearMoneda } from '$lib/utils/precios';

	const estado = $derived(
		(['pendientes', 'vencidos'].includes(parametro('estado')) ? parametro('estado') : 'todos') as
			'todos' | 'pendientes' | 'vencidos'
	);
	const pagina = $derived(Number(parametro('page', '1')) || 1);
	const datos = $derived(await getComprobantes({ busqueda: parametro('search'), estado, pagina }));
	type Fila = (typeof datos.data)[number];

	function vencimiento(fila: Fila) {
		if (!fila.fecha_vencimiento || fila.saldo <= 0.009 || fila.anulado) return null;
		const dias = diasHasta(fila.fecha_vencimiento);
		if (dias < 0) return { texto: `vencida hace ${-dias} d`, clase: 'text-error' };
		if (dias <= 7)
			return { texto: dias === 0 ? 'vence hoy' : `vence en ${dias} d`, clase: 'text-warning' };
		return null;
	}
</script>

<Listado
	titulo="Compras"
	datos={datos.data}
	total={datos.total}
	pagina={datos.pagina}
	paginas={datos.paginas}
	buscar="Buscar proveedor, número o detalle"
	vacio="No hay comprobantes en esta vista"
>
	{#snippet acciones()}
		<Can modulo="finanzas" accion="create">
			<a class="btn btn-sm" href={resolve('/finanzas/pagos/nueva')}>Nueva orden de pago</a>
			<a class="btn btn-primary btn-sm" href={resolve('/finanzas/compras/nuevo')}>
				<Icono nombre="mas_simple" /> Cargar comprobante
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<div class="flex flex-wrap items-center gap-3">
			<div role="tablist" class="tabs-box tabs tabs-sm">
				{#each [['todos', 'Todos'], ['pendientes', 'A pagar'], ['vencidos', 'Vencidos']] as [valor, etiqueta] (valor)}
					<button
						role="tab"
						class={['tab', estado === valor && 'tab-active']}
						aria-selected={estado === valor}
						onclick={() => filtrar({ estado: valor === 'todos' ? null : valor })}
					>
						{etiqueta}
					</button>
				{/each}
			</div>
			<p class="text-sm text-base-content/70">
				A pagar <strong class="tabular-nums">
					{formatearMoneda(datos.totales.pendiente, 'ARS')}
				</strong>
				{#if datos.totales.vencido}
					· <span class="text-error">vencido {formatearMoneda(datos.totales.vencido, 'ARS')}</span>
				{/if}
				{#if datos.totales.proximos}
					· próximos 7 días {formatearMoneda(datos.totales.proximos, 'ARS')}
				{/if}
			</p>
		</div>
	{/snippet}
	{#snippet header()}
		<th>Fecha</th>
		<th>Comprobante</th>
		<th>Proveedor</th>
		<th>Categoría</th>
		<th class="text-right">Total</th>
		<th class="text-right">Saldo</th>
	{/snippet}
	{#snippet row(fila: Fila)}
		{@const aviso = vencimiento(fila)}
		<td class="whitespace-nowrap text-base-content/70">{formatearFecha(fila.fecha)}</td>
		<td>
			<a
				class="enlace-fila font-mono whitespace-nowrap"
				href={resolve(`/finanzas/compras/${fila.id}`)}
			>
				{fila.codigo}
			</a>
			{#if fila.anulado}<span class="badge badge-soft badge-xs badge-error">Anulado</span>{/if}
		</td>
		<td>
			<p class="max-w-60 truncate">{fila.proveedor}</p>
			{#if fila.descripcion}<p class="secundario max-w-60 truncate">{fila.descripcion}</p>{/if}
		</td>
		<td class="text-sm text-base-content/70">{ETIQUETA_CATEGORIA[fila.categoria]}</td>
		<td class={['numero', fila.anulado && 'line-through opacity-50']}>
			{esNotaCredito(fila.tipo) ? '−' : ''}{formatearMoneda(fila.total, fila.moneda)}
		</td>
		<td class="numero">
			{#if !fila.anulado && fila.saldo > 0.009}
				<p class="font-medium">{formatearMoneda(fila.saldo, fila.moneda)}</p>
				{#if aviso}<p class={['text-xs', aviso.clase]}>{aviso.texto}</p>{/if}
			{:else if !fila.anulado}
				<span class="badge badge-soft badge-sm badge-success">
					{esNotaCredito(fila.tipo) ? 'Aplicada' : 'Pagada'}
				</span>
			{/if}
		</td>
	{/snippet}
</Listado>
