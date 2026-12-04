<script lang="ts">
	import { resolve } from '$app/paths';
	import { Can, EstadoBadge, Seccion } from '$lib/ui';
	import { getFacturasDePedido } from '$lib/modulos/finanzas/facturas.remote';
	import { ESTADO_FACTURA, claseFactura } from '$lib/modulos/finanzas/tipos';
	import { formatearFecha } from '$lib/utils/fechas';
	import { formatearMoneda } from '$lib/utils/precios';

	let { pedidoId }: { pedidoId: number } = $props();

	const facturas = $derived(await getFacturasDePedido(pedidoId));
</script>

<Seccion titulo="Facturas">
	{#snippet acciones()}
		<Can modulo="finanzas" accion="create">
			<a class="btn btn-sm" href={resolve(`/finanzas/facturas/nueva?pedido=${pedidoId}`)}>
				+ Facturar
			</a>
		</Can>
	{/snippet}
	{#if facturas.length}
		<ul class="list -mx-4 sm:-mx-5">
			{#each facturas as factura (factura.id)}
				<li class="list-row items-center">
					<a class="font-mono link-hover" href={resolve(`/finanzas/facturas/${factura.id}`)}>
						{factura.codigo}
					</a>
					<span class="text-sm text-base-content/60">
						{formatearFecha(factura.fecha)}
						{#if factura.estado !== 'autorizada'}
							<EstadoBadge class="badge-xs" estado={ESTADO_FACTURA[factura.estado]} />
						{:else if factura.simulada}
							<span class="badge badge-soft badge-xs badge-warning">Simulada</span>
						{/if}
					</span>
					<span class={['numero', factura.estado !== 'autorizada' && 'opacity-50']}>
						{formatearMoneda(
							claseFactura(factura.tipo) === 'credito' ? -factura.total : factura.total,
							'ARS'
						)}
					</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-base-content/60">Todavía no se facturó.</p>
	{/if}
</Seccion>
