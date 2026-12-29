<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		Can,
		EstadoBadge,
		FormFieldWrapper,
		Historial,
		Icono,
		Modal,
		PageLayout,
		Seccion,
		deRuta,
		EncabezadoDetalle
	} from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import ChequePropioDialog from '#lib/modulos/finanzas/componentes/ChequePropioDialog.svelte';
	import { anularOrdenPago, getOrdenPago } from '#lib/modulos/finanzas/pagos.remote.ts';
	import {
		ESTADO_CHEQUE,
		ETIQUETA_CONDICION_IVA,
		ETIQUETA_MEDIO_PAGO
	} from '#lib/modulos/finanzas/tipos.ts';
	import VerAsiento from '#lib/modulos/finanzas/componentes/VerAsiento.svelte';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const idRuta = deRuta('/(app)/finanzas/pagos/[id=entero]', ({ id }) => id);
	const id = $derived(idRuta());
	const orden = $derived(await getOrdenPago(id));
	const retencion = $derived(orden.medios.find((m) => m.tipo === 'retencion'));
	const domicilio = $derived(
		[orden.calle, orden.numero_calle, orden.ciudad, orden.provincia].filter(Boolean).join(' ')
	);

	let dialogoCheque = $state<ChequePropioDialog>();
	let anulando = $state(false);
	let motivo = $state('');
	let guardando = $state(false);

	async function anular() {
		if (guardando) return;
		guardando = true;
		try {
			await anularOrdenPago({ orden_id: orden.id, motivo });
			toast.success('Orden anulada');
			anulando = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo anular'));
		} finally {
			guardando = false;
		}
	}

	const etiquetaMedio = (medio: (typeof orden.medios)[number]) =>
		medio.tipo === 'cheque_propio' && medio.cheque?.electronico
			? 'E-cheq propio'
			: ETIQUETA_MEDIO_PAGO[medio.tipo];
	let asiento = $state<VerAsiento>();
</script>

<PageLayout>
	<EncabezadoDetalle
		class="print:hidden"
		titulo="Orden de pago {orden.codigo}"
		volver={{ href: '/finanzas/pagos', etiqueta: 'Pagos' }}
		estado={orden.anulado ? { nombre: 'Anulada', color: 'error' } : null}
	>
		{#snippet subtitulo()}
			<a class="link-hover" href={resolve(`finanzas/proveedores/${orden.proveedor_id}`)}>
				{orden.proveedor}
			</a>
			· registrada por {orden.usuario ?? '—'}
		{/snippet}
		{#snippet acciones()}
			<button class="btn btn-primary btn-sm" onclick={() => window.print()}>
				<Icono nombre="imprimir" /> Imprimir
			</button>
		{/snippet}
		{#snippet menu()}
			{#if !orden.anulado}
				<li><button onclick={() => asiento?.abrir()}>Ver asiento</button></li>
			{/if}
			{#if !orden.anulado}
				<Can modulo="finanzas" accion="delete">
					<li><button class="text-error" onclick={() => (anulando = true)}>Anular</button></li>
				</Can>
			{/if}
		{/snippet}
	</EncabezadoDetalle>
	<VerAsiento bind:this={asiento} libro="pagos" id={orden.id} />

	{#if orden.anulado}
		<div role="alert" class="alert alert-soft alert-error print:hidden">
			Anulada: {orden.motivo_anulacion}
		</div>
	{/if}

	<article class="flex flex-col gap-6 seccion print:border-0 print:p-0">
		<div class="flex flex-wrap items-start justify-between gap-4 border-b border-base-300 pb-4">
			<div>
				<p class="text-lg font-semibold">{orden.empresa?.razon_social ?? ''}</p>
				<p class="text-sm text-suave">Orden de pago</p>
			</div>
			<div class="text-right text-sm">
				<p class="font-mono text-lg font-semibold">{orden.codigo}</p>
				<p>{formatearFecha(orden.fecha)}</p>
			</div>
		</div>

		<dl class="datos">
			<div class="col-span-2">
				<dt>Pagamos a</dt>
				<dd class="font-medium">{orden.proveedor}</dd>
			</div>
			{#if orden.cuit}
				<div>
					<dt>CUIT</dt>
					<dd class="font-mono">{orden.cuit}</dd>
				</div>
			{/if}
			<div>
				<dt>Total</dt>
				<dd class="font-semibold tabular-nums">{formatearMoneda(orden.total, orden.moneda)}</dd>
			</div>
		</dl>

		<section class="flex flex-col gap-2">
			<h2 class="font-semibold">Comprobantes cancelados</h2>
			{#if orden.imputaciones.length}
				<div class="overflow-x-auto rounded-box border border-base-300">
					<table class="table table-sm">
						<thead>
							<tr>
								<th>Comprobante</th>
								<th>Fecha</th>
								<th class="text-right">Total</th>
								<th class="text-right">Pagado</th>
							</tr>
						</thead>
						<tbody>
							{#each orden.imputaciones as imputacion (imputacion.id)}
								<tr>
									<td>
										<a
											class="font-mono link-hover"
											href={resolve(`finanzas/compras/${imputacion.comprobante_id}`)}
										>
											{imputacion.codigo}
										</a>
									</td>
									<td class="text-suave">{formatearFecha(imputacion.fecha)}</td>
									<td class="numero">{formatearMoneda(imputacion.total, orden.moneda)}</td>
									<td class="numero">
										{imputacion.credito ? '−' : ''}{formatearMoneda(
											imputacion.importe,
											orden.moneda
										)}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{:else}
				<p class="text-sm text-suave">Pago a cuenta, sin comprobantes imputados.</p>
			{/if}
		</section>

		<section class="flex flex-col gap-2">
			<h2 class="font-semibold">Valores entregados</h2>
			<div class="overflow-x-auto rounded-box border border-base-300">
				<table class="table table-sm">
					<thead>
						<tr>
							<th>Medio</th>
							<th>Detalle</th>
							<th class="text-right">Importe</th>
						</tr>
					</thead>
					<tbody>
						{#each orden.medios as medio (medio.id)}
							<tr>
								<td class="whitespace-nowrap">{etiquetaMedio(medio)}</td>
								<td>
									{#if medio.cheque?.id}
										<p>
											{medio.cheque.banco} N° <span class="font-mono">{medio.cheque.numero}</span>
											· pago {formatearFecha(medio.cheque.fecha_pago)}
										</p>
										<span class="print:hidden">
											<EstadoBadge class="badge-xs" estado={ESTADO_CHEQUE[medio.cheque.estado]} />
											{#if medio.tipo === 'cheque_propio' && medio.cheque.estado === 'emitido'}
												{@const cheque = medio.cheque}
												<Can modulo="finanzas" accion="edit">
													<button
														class="btn btn-ghost btn-xs"
														onclick={() => dialogoCheque?.abrir(cheque, 'corregir')}
													>
														Corregir
													</button>
													<button
														class="btn btn-ghost btn-xs"
														onclick={() => dialogoCheque?.abrir(cheque, 'reponer')}
													>
														Reponer
													</button>
												</Can>
											{/if}
										</span>
									{:else if medio.tipo === 'retencion'}
										Certificado {medio.codigo_certificado} · régimen {medio.regimen}
									{:else}
										{medio.cuenta ?? ''}
										{#if medio.detalle}· {medio.detalle}{/if}
									{/if}
								</td>
								<td class="numero">{formatearMoneda(medio.importe, orden.moneda)}</td>
							</tr>
						{/each}
					</tbody>
					<tfoot>
						<tr>
							<th colspan="2">Total</th>
							<th class="numero">{formatearMoneda(orden.total, orden.moneda)}</th>
						</tr>
					</tfoot>
				</table>
			</div>
			{#if orden.a_cuenta > 0.009}
				<p class="text-sm">
					Queda como anticipo al proveedor:
					<strong class="tabular-nums">{formatearMoneda(orden.a_cuenta, orden.moneda)}</strong>
				</p>
			{/if}
		</section>

		{#if orden.observaciones}
			<p class="text-sm whitespace-pre-line text-suave">{orden.observaciones}</p>
		{/if}

		<div class="hidden pt-16 print:flex print:justify-end">
			<p class="w-64 border-t border-base-content/40 pt-1 text-center text-sm">Recibí conforme</p>
		</div>
	</article>

	{#if retencion}
		<article class="flex flex-col gap-4 seccion print:break-before-page print:border-0 print:p-0">
			<div class="flex flex-wrap items-start justify-between gap-4 border-b border-base-300 pb-4">
				<div>
					<p class="text-lg font-semibold">Certificado de retención</p>
					<p class="text-sm text-suave">Impuesto a las Ganancias · RG 830</p>
				</div>
				<div class="text-right text-sm">
					<p class="font-mono text-lg font-semibold">{retencion.codigo_certificado}</p>
					<p>{formatearFecha(orden.fecha)}</p>
				</div>
			</div>
			<div class="grid gap-6 sm:grid-cols-2">
				<dl class="datos">
					<div class="col-span-full">
						<dt>Agente de retención</dt>
						<dd class="font-medium">{orden.empresa?.razon_social ?? ''}</dd>
					</div>
					<div>
						<dt>CUIT</dt>
						<dd class="font-mono">{orden.empresa?.cuit ?? '—'}</dd>
					</div>
					{#if orden.empresa?.direccion}
						<div class="col-span-full">
							<dt>Domicilio</dt>
							<dd>{orden.empresa.direccion}</dd>
						</div>
					{/if}
				</dl>
				<dl class="datos">
					<div class="col-span-full">
						<dt>Sujeto retenido</dt>
						<dd class="font-medium">{orden.proveedor}</dd>
					</div>
					<div>
						<dt>CUIT</dt>
						<dd class="font-mono">{orden.cuit ?? '—'}</dd>
					</div>
					<div>
						<dt>Condición</dt>
						<dd>{ETIQUETA_CONDICION_IVA[orden.condicion_iva]}</dd>
					</div>
					{#if domicilio}
						<div class="col-span-full">
							<dt>Domicilio</dt>
							<dd>{domicilio}</dd>
						</div>
					{/if}
				</dl>
			</div>
			<table class="table table-sm">
				<tbody>
					<tr>
						<td>Régimen</td>
						<td class="text-right">{retencion.regimen} · {retencion.detalle}</td>
					</tr>
					<tr>
						<td>Comprobante de pago</td>
						<td class="text-right font-mono">{orden.codigo}</td>
					</tr>
					<tr>
						<td>Monto sujeto a retención</td>
						<td class="numero">{formatearMoneda(retencion.base_imponible, 'ARS')}</td>
					</tr>
					<tr>
						<td class="font-semibold">Importe retenido</td>
						<td class="numero font-semibold">{formatearMoneda(retencion.importe, 'ARS')}</td>
					</tr>
				</tbody>
			</table>
			<div class="hidden pt-16 print:flex print:justify-end">
				<p class="w-64 border-t border-base-content/40 pt-1 text-center text-sm">
					Firma del agente de retención
				</p>
			</div>
		</article>
	{/if}

	{#if orden.historial.length}
		<div class="print:hidden">
			<Seccion titulo="Cambios">
				<Historial eventos={orden.historial} />
			</Seccion>
		</div>
	{/if}
</PageLayout>

<ChequePropioDialog bind:this={dialogoCheque} />

<Modal
	bind:open={anulando}
	titulo="Anular orden de pago"
	descripcion="Se borran los movimientos de caja y banco, los cheques de cartera vuelven a cartera, los cheques propios quedan anulados y los comprobantes vuelven a estar pendientes."
	accion={{
		etiqueta: 'Anular orden',
		onclick: anular,
		pendiente: guardando,
		peligro: true,
		deshabilitada: !motivo.trim()
	}}
>
	<FormFieldWrapper label="Motivo" id="anular-op-motivo" required>
		<input id="anular-op-motivo" class="input" maxlength="200" bind:value={motivo} />
	</FormFieldWrapper>
</Modal>
