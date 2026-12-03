<script lang="ts">
	import { resolve } from '$app/paths';
	import { Can, Icono, MenuDesplegable, PageLayout, Seccion, Table } from '$lib/ui';
	import CuentaDialog from '$lib/modulos/finanzas/componentes/CuentaDialog.svelte';
	import MovimientoDialog from '$lib/modulos/finanzas/componentes/MovimientoDialog.svelte';
	import {
		getCuentas,
		getResumenCheques,
		getUltimosMovimientos
	} from '$lib/modulos/finanzas/tesoreria.remote';
	import { ETIQUETA_MOVIMIENTO, ETIQUETA_TIPO_CUENTA } from '$lib/modulos/finanzas/tipos';
	import { formatearFecha } from '$lib/utils/fechas';
	import { formatearMoneda } from '$lib/utils/precios';

	const [cuentas, cheques, movimientos] = $derived(
		await Promise.all([getCuentas(), getResumenCheques(), getUltimosMovimientos()])
	);

	let dialogoCuenta = $state<CuentaDialog>();
	let dialogoMovimiento = $state<MovimientoDialog>();

	const activas = $derived(cuentas.filter((cuenta) => cuenta.activa));
	const inactivas = $derived(cuentas.filter((cuenta) => !cuenta.activa));
	const totalPesos = $derived(
		activas.filter((c) => c.moneda === 'ARS').reduce((suma, c) => suma + c.saldo_hoy, 0)
	);
	const totalDolares = $derived(
		activas.filter((c) => c.moneda === 'USD').reduce((suma, c) => suma + c.saldo_hoy, 0)
	);
	const aConciliar = $derived(
		activas.filter((c) => c.tipo === 'banco').reduce((suma, c) => suma + c.pendientes, 0)
	);
</script>

<PageLayout>
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">Tesorería</h1>
			<p class="text-sm text-base-content/60">Cajas, bancos y cheques de la empresa</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<Can modulo="finanzas" accion="edit">
				<button class="btn btn-ghost btn-sm" onclick={() => dialogoCuenta?.abrir()}>
					Nueva cuenta
				</button>
			</Can>
			<Can modulo="finanzas" accion="create">
				<button
					class="btn btn-sm"
					disabled={!activas.length}
					onclick={() => dialogoMovimiento?.abrir()}
				>
					Movimiento
				</button>
				<a class="btn btn-primary btn-sm" href={resolve('/finanzas/cobranzas/nuevo')}>
					<Icono nombre="mas_simple" /> Nuevo recibo
				</a>
			</Can>
		</div>
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-base-content/60">Disponible en pesos</span>
			<span class="text-2xl font-semibold tabular-nums">{formatearMoneda(totalPesos, 'ARS')}</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-base-content/60">Disponible en dólares</span>
			<span class="text-2xl font-semibold tabular-nums">
				{formatearMoneda(totalDolares, 'USD')}
			</span>
		</article>
		<a class="flex flex-col gap-1 seccion hover:border-primary" href={resolve('/finanzas/cheques')}>
			<span class="text-sm text-base-content/60">Cheques en cartera</span>
			<span class="text-2xl font-semibold tabular-nums">
				{formatearMoneda(cheques.total, 'ARS')}
			</span>
			<span class="text-xs text-base-content/60">
				{cheques.cantidad}
				{cheques.cantidad === 1 ? 'cheque' : 'cheques'}
				{#if cheques.al_cobro}
					· <span class="font-medium text-warning">{cheques.al_cobro} ya al cobro</span>
				{/if}
			</span>
		</a>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-base-content/60">Movimientos a conciliar</span>
			<span class="text-2xl font-semibold tabular-nums">{aConciliar}</span>
			<span class="text-xs text-base-content/60">
				{#if cheques.propios}
					{cheques.propios} cheques propios a debitar ({formatearMoneda(
						cheques.total_propios,
						'ARS'
					)})
				{:else if cheques.depositados}
					{cheques.depositados} depositados sin acreditar ({formatearMoneda(
						cheques.total_depositado,
						'ARS'
					)})
				{:else}
					En las cuentas bancarias
				{/if}
			</span>
		</article>
	</section>

	{#if !cuentas.length}
		<section class="flex flex-col items-start gap-3 seccion">
			<h2 class="text-lg font-semibold">Empezá cargando tus cuentas</h2>
			<p class="max-w-prose text-sm text-base-content/70">
				Creá una cuenta por cada banco y una caja para el efectivo, con el saldo real del día en que
				empezás. Los recibos, depósitos de cheques y gastos se van sumando solos.
			</p>
			<Can modulo="finanzas" accion="edit">
				<button class="btn btn-primary btn-sm" onclick={() => dialogoCuenta?.abrir()}>
					Crear la primera cuenta
				</button>
			</Can>
		</section>
	{:else}
		<section class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
			{#each activas as cuenta (cuenta.id)}
				<article
					class="relative flex flex-col gap-3 seccion transition-colors hover:border-primary"
				>
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<a
								class="font-semibold after:absolute after:inset-0 after:content-['']"
								href={resolve(`/finanzas/cuentas/${cuenta.id}`)}
							>
								{cuenta.nombre}
							</a>
							<p class="secundario truncate">
								{ETIQUETA_TIPO_CUENTA[cuenta.tipo]} · {cuenta.moneda}
								{#if cuenta.banco}· {cuenta.banco}{/if}
							</p>
						</div>
						<Can modulo="finanzas" accion="edit">
							<div class="relative z-10">
								<MenuDesplegable
									alFinal
									class="btn btn-square btn-ghost btn-xs"
									titulo="Acciones de la cuenta"
								>
									{#snippet etiqueta()}<Icono nombre="mas" />{/snippet}
									<li><button onclick={() => dialogoCuenta?.abrir(cuenta)}>Editar</button></li>
									<li>
										<button onclick={() => dialogoMovimiento?.abrir(cuenta.id)}>
											Registrar movimiento
										</button>
									</li>
								</MenuDesplegable>
							</div>
						</Can>
					</div>
					<div>
						<p class="text-2xl font-semibold tabular-nums">
							{formatearMoneda(cuenta.saldo_hoy, cuenta.moneda)}
						</p>
						{#if Math.abs(cuenta.saldo - cuenta.saldo_hoy) >= 0.01}
							<p class="text-xs text-base-content/60">
								Proyectado {formatearMoneda(cuenta.saldo, cuenta.moneda)}
							</p>
						{/if}
					</div>
					{#if cuenta.tipo === 'banco'}
						<div class="flex items-center justify-between text-xs text-base-content/60">
							<span>Conciliado {formatearMoneda(cuenta.saldo_conciliado, cuenta.moneda)}</span>
							{#if cuenta.pendientes}
								<span class="badge badge-soft badge-sm badge-warning">
									{cuenta.pendientes} a conciliar
								</span>
							{:else}
								<span class="badge badge-soft badge-sm badge-success">Al día</span>
							{/if}
						</div>
					{/if}
				</article>
			{/each}
		</section>

		<Seccion titulo="Últimos movimientos">
			{#snippet acciones()}
				<a class="btn btn-ghost btn-xs" href={resolve('/finanzas/cobranzas')}>Ver recibos</a>
			{/snippet}
			<div class="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5">
				<Table data={movimientos} emptyMessage="Todavía no hay movimientos">
					{#snippet header()}
						<th>Fecha</th>
						<th>Cuenta</th>
						<th>Concepto</th>
						<th class="text-right">Importe</th>
					{/snippet}
					{#snippet row(movimiento)}
						<td class="whitespace-nowrap text-base-content/70">
							{formatearFecha(movimiento.fecha)}
						</td>
						<td>
							<a
								class="enlace-fila whitespace-nowrap"
								href={resolve(`/finanzas/cuentas/${movimiento.cuenta_id}`)}
							>
								{movimiento.cuenta}
							</a>
						</td>
						<td>
							<p class="max-w-md truncate">{movimiento.descripcion}</p>
							<p class="secundario">{ETIQUETA_MOVIMIENTO[movimiento.tipo]}</p>
						</td>
						<td class={['numero font-medium', movimiento.importe < 0 && 'text-error']}>
							{formatearMoneda(movimiento.importe, movimiento.moneda)}
						</td>
					{/snippet}
				</Table>
			</div>
		</Seccion>

		{#if inactivas.length}
			<p class="text-sm text-base-content/60">
				Cuentas inactivas:
				{#each inactivas as cuenta, indice (cuenta.id)}
					<a class="link" href={resolve(`/finanzas/cuentas/${cuenta.id}`)}>
						{cuenta.nombre}
					</a>{indice < inactivas.length - 1 ? ', ' : ''}
				{/each}
			</p>
		{/if}
	{/if}
</PageLayout>

<CuentaDialog bind:this={dialogoCuenta} />
<MovimientoDialog bind:this={dialogoMovimiento} {cuentas} />
