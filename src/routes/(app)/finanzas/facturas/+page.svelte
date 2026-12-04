<script lang="ts">
	import { resolve } from '$app/paths';
	import { Can, EstadoBadge, Icono, Listado, filtrar, parametro } from '$lib/ui';
	import ConfigFacturacionDialog from '$lib/modulos/finanzas/componentes/ConfigFacturacionDialog.svelte';
	import { getConfigFacturacion, getFacturas } from '$lib/modulos/finanzas/facturas.remote';
	import { ESTADO_FACTURA, claseFactura } from '$lib/modulos/finanzas/tipos';
	import { formatearFecha } from '$lib/utils/fechas';
	import { formatearMoneda } from '$lib/utils/precios';

	const CLASES = ['todas', 'factura', 'credito', 'debito', 'sin_cae'] as const;
	type Clase = (typeof CLASES)[number];
	const ETIQUETA_CLASE: Record<Clase, string> = {
		todas: 'Todos los comprobantes',
		factura: 'Facturas',
		credito: 'Notas de crédito',
		debito: 'Notas de débito',
		sin_cae: 'Sin CAE'
	};

	const pagina = $derived(Number(parametro('page', '1')) || 1);
	const clase = $derived(
		(CLASES as readonly string[]).includes(parametro('clase'))
			? (parametro('clase') as Clase)
			: 'todas'
	);
	const desde = $derived(parametro('desde'));
	const hasta = $derived(parametro('hasta'));
	const [facturas, config] = $derived(
		await Promise.all([
			getFacturas({
				busqueda: parametro('search'),
				clase,
				desde: desde || undefined,
				hasta: hasta || undefined,
				pagina
			}),
			getConfigFacturacion()
		])
	);
	type Factura = (typeof facturas.data)[number];

	let dialogo = $state<ConfigFacturacionDialog>();

	const firmado = (f: Factura) => (claseFactura(f.tipo) === 'credito' ? -f.total : f.total);
</script>

<Listado
	titulo="Facturas"
	datos={facturas.data}
	total={facturas.total}
	pagina={facturas.pagina}
	paginas={facturas.paginas}
	buscar="Buscar cliente, CUIT o número"
	vacio="No hay comprobantes en esta vista"
>
	{#snippet acciones()}
		<Can modulo="finanzas" accion="edit">
			<button class="btn btn-ghost btn-sm" onclick={() => dialogo?.abrir(config)}>
				<Icono nombre="ajustes" /> Datos fiscales
			</button>
		</Can>
		<Can modulo="finanzas" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('/finanzas/facturas/nueva')}>
				<Icono nombre="mas_simple" /> Nueva factura
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<select
			class="select w-48 select-sm"
			aria-label="Tipo de comprobante"
			value={clase}
			onchange={(event) =>
				filtrar({
					clase: event.currentTarget.value === 'todas' ? null : event.currentTarget.value
				})}
		>
			{#each CLASES as opcion (opcion)}
				<option value={opcion}>{ETIQUETA_CLASE[opcion]}</option>
			{/each}
		</select>
		<label class="input w-40 input-sm">
			<span class="label">Desde</span>
			<input
				type="date"
				value={desde}
				onchange={(event) => filtrar({ desde: event.currentTarget.value || null })}
			/>
		</label>
		<label class="input w-40 input-sm">
			<span class="label">Hasta</span>
			<input
				type="date"
				value={hasta}
				onchange={(event) => filtrar({ hasta: event.currentTarget.value || null })}
			/>
		</label>
	{/snippet}
	{#snippet herramientas()}
		{#if config.simulada}
			<span class="badge badge-soft badge-warning">Modo prueba: no se envía a ARCA</span>
		{:else if config.punto_venta}
			<span class="badge badge-soft badge-success">ARCA · Punto de venta {config.punto_venta}</span>
		{/if}
	{/snippet}
	{#snippet header()}
		<th>Comprobante</th>
		<th>Fecha</th>
		<th>Cliente</th>
		<th>Pedido</th>
		<th class="hidden text-right xl:table-cell">Neto</th>
		<th class="hidden text-right xl:table-cell">IVA</th>
		<th class="text-right">Total</th>
	{/snippet}
	{#snippet row(factura: Factura)}
		<td class="whitespace-nowrap">
			<a class="enlace-fila font-mono" href={resolve(`/finanzas/facturas/${factura.id}`)}>
				{factura.codigo}
			</a>
			{#if factura.estado !== 'autorizada'}
				<EstadoBadge class="badge-xs" estado={ESTADO_FACTURA[factura.estado]} />
			{:else if factura.simulada}
				<span class="badge badge-soft badge-xs badge-warning">Simulada</span>
			{/if}
		</td>
		<td class="whitespace-nowrap text-base-content/70">{formatearFecha(factura.fecha)}</td>
		<td>
			<p class="max-w-64 truncate">{factura.cliente}</p>
			<p class="secundario font-mono whitespace-nowrap">{factura.documento}</p>
		</td>
		<td>
			{#if factura.pedido_id && factura.pedido}
				<a
					class="font-mono text-sm whitespace-nowrap link-hover"
					href={resolve(`/pedidos/${factura.pedido_id}`)}
				>
					{factura.pedido}
				</a>
			{/if}
		</td>
		<td class="numero hidden text-base-content/70 xl:table-cell">
			{formatearMoneda(
				claseFactura(factura.tipo) === 'credito' ? -factura.neto : factura.neto,
				'ARS'
			)}
		</td>
		<td class="numero hidden text-base-content/70 xl:table-cell">
			{formatearMoneda(
				claseFactura(factura.tipo) === 'credito' ? -factura.iva : factura.iva,
				'ARS'
			)}
		</td>
		<td class={['numero font-medium', factura.estado !== 'autorizada' && 'opacity-50']}>
			{formatearMoneda(firmado(factura), 'ARS')}
		</td>
	{/snippet}
	{#snippet footer()}
		<th colspan="4">
			Autorizados en esta vista
			{#if facturas.resumen.sinCae}
				<span class="ml-2 badge badge-soft badge-sm badge-warning">
					{facturas.resumen.sinCae} sin CAE
				</span>
			{/if}
		</th>
		<th class="numero hidden xl:table-cell">{formatearMoneda(facturas.resumen.neto, 'ARS')}</th>
		<th class="numero hidden xl:table-cell">{formatearMoneda(facturas.resumen.iva, 'ARS')}</th>
		<th class="numero">{formatearMoneda(facturas.resumen.total, 'ARS')}</th>
	{/snippet}
	{#snippet tarjeta(factura: Factura)}
		<a
			class="flex items-start justify-between gap-3"
			href={resolve(`/finanzas/facturas/${factura.id}`)}
		>
			<div class="min-w-0">
				<p class="font-mono font-medium">{factura.codigo}</p>
				<p class="truncate text-sm">{factura.cliente}</p>
				<p class="secundario">{formatearFecha(factura.fecha)}</p>
			</div>
			<p class="font-semibold tabular-nums">{formatearMoneda(firmado(factura), 'ARS')}</p>
		</a>
	{/snippet}
</Listado>

<ConfigFacturacionDialog bind:this={dialogo} />
