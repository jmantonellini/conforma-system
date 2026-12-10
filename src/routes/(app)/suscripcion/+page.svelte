<script lang="ts">
	import { FormFieldWrapper, PageLayout } from '$lib/ui';
	import { confirmarYEjecutar } from '$lib/ui/confirmar.svelte';
	import { toast } from '$lib/ui/toast.svelte';
	import { formatearFecha } from '$lib/utils/fechas';
	import { formatearMoneda } from '$lib/utils/precios';
	import { mensajeError } from '$lib/utils/errores';
	import {
		cancelarMiSuscripcion,
		getMiSuscripcion,
		suscribirme
	} from '$lib/modulos/suscripcion/suscripcion.remote';

	const datos = $derived(await getMiSuscripcion());
	const suscripcion = $derived(datos.suscripcion);
	const acceso = $derived(datos.acceso);
	const debitoActivo = $derived(suscripcion?.estado === 'activa');

	let email = $state('');
	let enviando = $state(false);
	const emailUsado = $derived(email || datos.emailSugerido);

	const ESTADO_COBRO: Record<string, string> = {
		approved: 'Cobrado',
		authorized: 'Cobrado',
		pending: 'Pendiente',
		in_process: 'En proceso',
		rejected: 'Rechazado',
		cancelled: 'Cancelado',
		canceled: 'Cancelado',
		refunded: 'Devuelto',
		charged_back: 'Contracargo'
	};

	async function suscribir() {
		if (!emailUsado) return toast.error('Poné el email de tu cuenta de Mercado Pago');
		enviando = true;
		try {
			const enlace = await suscribirme({ email: emailUsado });
			window.location.href = enlace;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo iniciar la suscripción'));
			enviando = false;
		}
	}

	const cancelar = () =>
		confirmarYEjecutar({
			titulo: 'Cancelar suscripción',
			accion: 'Cancelar suscripción',
			mensaje:
				'Mercado Pago deja de cobrar. Seguís usando el sistema hasta el final del período pago; después se bloquea hasta que te vuelvas a suscribir.',
			ejecutar: () => cancelarMiSuscripcion(),
			exito: 'Suscripción cancelada'
		});
</script>

<PageLayout>
	<header class="encabezado-fijo">
		<h1 class="text-2xl font-semibold tracking-tight">Suscripción</h1>
		<p class="text-sm text-base-content/60">
			El abono mensual del sistema, con débito por Mercado Pago.
		</p>
	</header>

	{#if acceso.tipo === 'libre'}
		<div class="card bg-base-100 card-border">
			<div class="card-body">
				<p>Tu empresa no paga suscripción.</p>
			</div>
		</div>
	{:else}
		<div class="card bg-base-100 card-border">
			<div class="card-body gap-4">
				{#if acceso.tipo === 'vigente'}
					<div role="alert" class="alert alert-soft alert-success">
						<span>
							{suscripcion?.estado === 'prueba' && !debitoActivo ? 'Prueba gratis' : 'Al día'} hasta el
							{formatearFecha(acceso.hasta)}.
						</span>
					</div>
				{:else if acceso.tipo === 'gracia'}
					<div role="alert" class="alert alert-soft alert-warning">
						<span>
							Venció el {formatearFecha(acceso.hasta)}. El sistema se bloquea el
							{formatearFecha(acceso.bloqueaEl)} si no se registra el pago.
						</span>
					</div>
				{:else}
					<div role="alert" class="alert alert-soft alert-error">
						<span>
							La suscripción está vencida y el sistema está bloqueado. Tus datos se conservan:
							apenas se acredite el pago vuelve a funcionar.
						</span>
					</div>
				{/if}

				<div class="stats stats-vertical sm:stats-horizontal">
					<div class="stat px-0 sm:px-6 sm:first:pl-0">
						<div class="stat-title">Precio</div>
						<div class="stat-value text-2xl">
							{formatearMoneda(suscripcion?.precio_mensual, 'ARS')}
						</div>
						<div class="stat-desc">por mes</div>
					</div>
					<div class="stat px-0 sm:px-6">
						<div class="stat-title">Débito automático</div>
						<div class="stat-value text-2xl">{debitoActivo ? 'Activo' : 'No'}</div>
						<div class="stat-desc">
							{#if debitoActivo && suscripcion?.proximo_cobro}
								Próximo cobro: {formatearFecha(suscripcion.proximo_cobro)}
							{:else if debitoActivo}
								{suscripcion?.email_pagador}
							{:else}
								Sin medio de pago cargado
							{/if}
						</div>
					</div>
				</div>

				{#if !datos.puedeGestionar}
					<p class="text-sm text-base-content/70">
						Solo un administrador de tu empresa puede gestionar la suscripción.
					</p>
				{:else if !datos.mercadoPagoListo}
					<p class="text-sm text-base-content/70">
						Los pagos con Mercado Pago todavía no están habilitados. Escribinos y lo resolvemos.
					</p>
				{:else if debitoActivo}
					<div>
						<button class="btn btn-ghost text-error btn-sm" onclick={cancelar}>
							Cancelar suscripción
						</button>
					</div>
				{:else}
					<div class="max-w-md">
						<FormFieldWrapper
							id="email_mp"
							label="Email de tu cuenta de Mercado Pago"
							ayuda="Tiene que ser el mismo con el que entrás a Mercado Pago; si no, rechaza el pago."
						>
							<input
								id="email_mp"
								type="email"
								class="input"
								autocomplete="email"
								placeholder={datos.emailSugerido}
								bind:value={email}
							/>
						</FormFieldWrapper>
						<button class="btn mt-3 btn-primary" disabled={enviando} onclick={suscribir}>
							{#if enviando}<span class="loading loading-sm loading-spinner"></span>{/if}
							Suscribirme con Mercado Pago
						</button>
						<p class="mt-2 text-xs text-base-content/60">
							Te llevamos a Mercado Pago para cargar la tarjeta. El cobro es mensual y lo podés
							cancelar cuando quieras.
						</p>
					</div>
				{/if}
			</div>
		</div>

		{#if datos.cobros.length}
			<div class="card overflow-hidden">
				<table class="table">
					<thead>
						<tr><th>Fecha</th><th class="text-right">Monto</th><th>Estado</th></tr>
					</thead>
					<tbody>
						{#each datos.cobros as cobro (cobro.id)}
							<tr>
								<td>{formatearFecha(cobro.fecha)}</td>
								<td class="text-right tabular-nums">{formatearMoneda(cobro.monto, 'ARS')}</td>
								<td>{ESTADO_COBRO[cobro.estado_pago ?? ''] ?? cobro.estado}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	{/if}
</PageLayout>
