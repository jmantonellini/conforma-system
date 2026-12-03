<script lang="ts">
	import { resolve } from '$app/paths';
	import { EstadoBadge, PageLayout, Table, filtrar, parametro } from '$lib/ui';
	import PestanasCheques from '$lib/modulos/finanzas/componentes/PestanasCheques.svelte';
	import { getChequesPropios } from '$lib/modulos/finanzas/pagos.remote';
	import { ESTADO_CHEQUE, formatearOrdenPago } from '$lib/modulos/finanzas/tipos';
	import { diasHasta, formatearFecha } from '$lib/utils/fechas';
	import { formatearMoneda } from '$lib/utils/precios';

	const vista = $derived(parametro('vista') === 'todos' ? 'todos' : 'pendientes');
	const cheques = $derived(await getChequesPropios(vista));

	const total = $derived(
		cheques.filter((c) => c.estado === 'emitido').reduce((s, c) => s + c.importe, 0)
	);
	const proximos7 = $derived(
		cheques
			.filter((c) => c.estado === 'emitido' && diasHasta(c.fecha_pago) <= 7)
			.reduce((s, c) => s + c.importe, 0)
	);
</script>

<PageLayout>
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">Cheques propios</h1>
			<p class="text-sm text-base-content/60">
				Los cheques y e-cheqs que la empresa entregó a proveedores. Se marcan debitados al conciliar
				el banco.
			</p>
		</div>
		<PestanasCheques actual="propios" />
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-base-content/60">Emitidos sin debitar</span>
			<span class="text-2xl font-semibold tabular-nums">{formatearMoneda(total, 'ARS')}</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-base-content/60">Se debitan en 7 días</span>
			<span class={['text-2xl font-semibold tabular-nums', proximos7 && 'text-warning']}>
				{formatearMoneda(proximos7, 'ARS')}
			</span>
			<span class="text-xs text-base-content/60">Tiene que haber fondos en el banco</span>
		</article>
	</section>

	<section class="flex flex-col gap-3 seccion p-0! sm:p-0!">
		<div class="flex flex-wrap items-center gap-2 px-4 pt-4 sm:px-5">
			<select
				class="select w-56 select-sm"
				aria-label="Vista"
				value={vista}
				onchange={(event) =>
					filtrar({ vista: event.currentTarget.value === 'todos' ? 'todos' : null })}
			>
				<option value="pendientes">Sin debitar</option>
				<option value="todos">Todos</option>
			</select>
		</div>
		<Table data={cheques} emptyMessage="No hay cheques propios en esta vista">
			{#snippet header()}
				<th>Pago</th>
				<th>Cheque</th>
				<th>Proveedor</th>
				<th class="text-right">Importe</th>
				<th>Estado</th>
			{/snippet}
			{#snippet row(cheque)}
				<td class="whitespace-nowrap">
					<p>{formatearFecha(cheque.fecha_pago)}</p>
					<p class="secundario">emitido {formatearFecha(cheque.fecha_emision)}</p>
				</td>
				<td>
					<p class="font-medium">
						{cheque.cuenta} · <span class="font-mono">{cheque.numero}</span>
						{#if cheque.electronico}<span class="badge badge-soft badge-xs badge-info">
								E-cheq
							</span>{/if}
					</p>
				</td>
				<td>
					<p class="max-w-56 truncate">{cheque.proveedor ?? ''}</p>
					{#if cheque.orden_pago_id && cheque.orden_numero}
						<a class="secundario link" href={resolve(`/finanzas/pagos/${cheque.orden_pago_id}`)}>
							{formatearOrdenPago(cheque.orden_numero)}
						</a>
					{/if}
				</td>
				<td class="numero font-medium">{formatearMoneda(cheque.importe, cheque.moneda)}</td>
				<td>
					<EstadoBadge class="badge-sm" estado={ESTADO_CHEQUE[cheque.estado]} />
					{#if cheque.estado === 'emitido' && cheque.cuenta_id}
						<a
							class="secundario block link"
							href={resolve(`/finanzas/cuentas/${cheque.cuenta_id}`)}
						>
							Conciliar en el banco
						</a>
					{/if}
				</td>
			{/snippet}
		</Table>
	</section>
</PageLayout>
