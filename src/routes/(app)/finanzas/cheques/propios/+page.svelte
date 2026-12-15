<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		Can,
		EstadoBadge,
		Icono,
		MenuDesplegable,
		PageLayout,
		Table,
		filtrar,
		parametro
	} from '#lib/ui/index.ts';
	import ChequePropioDialog from '#lib/modulos/finanzas/componentes/ChequePropioDialog.svelte';
	import MovimientoDialog from '#lib/modulos/finanzas/componentes/MovimientoDialog.svelte';
	import PestanasCheques from '#lib/modulos/finanzas/componentes/PestanasCheques.svelte';
	import { getChequesPropios } from '#lib/modulos/finanzas/pagos.remote.ts';
	import { getCuentas } from '#lib/modulos/finanzas/tesoreria.remote.ts';
	import { ESTADO_CHEQUE, formatearOrdenPago } from '#lib/modulos/finanzas/tipos.ts';
	import { diasHasta, formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const vista = $derived(parametro('vista') === 'todos' ? 'todos' : 'pendientes');
	const [cheques, cuentas] = $derived(await Promise.all([getChequesPropios(vista), getCuentas()]));

	let dialogo = $state<ChequePropioDialog>();
	let dialogoMovimiento = $state<MovimientoDialog>();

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
			<h1 class="titulo-pagina">Cheques propios</h1>
			<p class="text-sm text-suave">
				Los cheques y e-cheqs que entregó la empresa. Se marcan debitados al conciliar el banco.
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<Can modulo="finanzas" accion="create">
				<button
					class="btn btn-sm"
					onclick={() => dialogoMovimiento?.abrir(undefined, 'egreso', { cheque: true })}
				>
					<Icono nombre="mas_simple" /> Cheque sin factura
				</button>
			</Can>
			<PestanasCheques actual="propios" />
		</div>
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Emitidos sin debitar</span>
			<span class="text-2xl font-semibold tabular-nums">{formatearMoneda(total, 'ARS')}</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Se debitan en 7 días</span>
			<span class={['text-2xl font-semibold tabular-nums', proximos7 && 'text-warning']}>
				{formatearMoneda(proximos7, 'ARS')}
			</span>
			<span class="text-xs text-suave">Tiene que haber fondos en el banco</span>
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
				<th>Proveedor o concepto</th>
				<th class="text-right">Importe</th>
				<th>Estado</th>
				<th class="w-0"></th>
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
					<p class="max-w-56 truncate">{cheque.proveedor ?? cheque.concepto ?? ''}</p>
					{#if cheque.orden_pago_id && cheque.orden_numero}
						<a class="secundario link" href={resolve(`finanzas/pagos/${cheque.orden_pago_id}`)}>
							{formatearOrdenPago(cheque.orden_numero)}
						</a>
					{/if}
				</td>
				<td class="numero font-medium">{formatearMoneda(cheque.importe, cheque.moneda)}</td>
				<td>
					<EstadoBadge class="badge-sm" estado={ESTADO_CHEQUE[cheque.estado]} />
					{#if cheque.estado === 'emitido' && cheque.cuenta_id}
						<a class="secundario block link" href={resolve(`finanzas/cuentas/${cheque.cuenta_id}`)}>
							Conciliar en el banco
						</a>
					{/if}
				</td>
				<td>
					{#if cheque.estado === 'emitido' && cheque.cuenta_id}
						<Can modulo="finanzas" accion="edit">
							<MenuDesplegable
								alFinal
								class="btn btn-square btn-ghost btn-xs"
								titulo="Acciones del cheque"
							>
								{#snippet etiqueta()}<Icono nombre="mas" />{/snippet}
								<li>
									<button onclick={() => dialogo?.abrir(cheque, 'corregir')}>
										Corregir número o fecha
									</button>
								</li>
								<li>
									<button onclick={() => dialogo?.abrir(cheque, 'reponer')}>
										Caducó: reponer cheque
									</button>
								</li>
							</MenuDesplegable>
						</Can>
					{/if}
				</td>
			{/snippet}
		</Table>
	</section>
</PageLayout>

<ChequePropioDialog bind:this={dialogo} />
<MovimientoDialog bind:this={dialogoMovimiento} {cuentas} />
