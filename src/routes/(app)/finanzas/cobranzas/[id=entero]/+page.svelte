<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		Can,
		EstadoBadge,
		FormFieldWrapper,
		Icono,
		Modal,
		PageLayout,
		deRuta,
		EncabezadoDetalle
	} from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import {
		anularRecibo,
		getFacturasConSaldo,
		getPedidosConSaldo,
		getRecibo,
		imputarRecibo
	} from '#lib/modulos/finanzas/cobranzas.remote.ts';
	import { ESTADO_CHEQUE, ETIQUETA_IMPUESTO, ETIQUETA_MEDIO } from '#lib/modulos/finanzas/tipos.ts';
	import VerAsiento from '#lib/modulos/finanzas/componentes/VerAsiento.svelte';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { convertirEntreMonedas } from '#lib/utils/moneda.ts';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal,
		redondearPrecio
	} from '#lib/utils/precios.ts';

	const idRuta = deRuta('/(app)/finanzas/cobranzas/[id=entero]', ({ id }) => id);
	const id = $derived(idRuta());
	const recibo = $derived(await getRecibo(id));
	const pedidosCliente = $derived(
		recibo.disponible > 0 ? await getPedidosConSaldo(recibo.contacto_id) : []
	);
	const facturasCliente = $derived(
		recibo.disponible > 0 && recibo.moneda === 'ARS'
			? await getFacturasConSaldo(recibo.contacto_id)
			: []
	);
	const pedidos = $derived(
		[
			...facturasCliente.map((f) => ({
				clave: `f${f.id}`,
				numero: f.codigo,
				fecha: f.fecha,
				moneda: 'ARS' as const,
				saldo: f.saldo
			})),
			...pedidosCliente.map((p) => ({
				clave: `p${p.id}`,
				numero: p.numero,
				fecha: p.fecha,
				moneda: p.moneda,
				saldo: p.saldo
			}))
		].sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime())
	);

	let anulando = $state(false);
	let motivo = $state('');
	let imputando = $state(false);
	let importes = $state<Record<string, string>>({});
	let guardando = $state(false);

	const totalImputar = $derived(
		redondearPrecio(
			Object.values(importes).reduce((s, valor) => s + (parsearNumeroDecimal(valor) ?? 0), 0)
		)
	);

	function saldoEnRecibo(pedido: (typeof pedidos)[number]) {
		if (pedido.moneda === recibo.moneda) return pedido.saldo;
		if (!recibo.tipo_cambio) return null;
		return convertirEntreMonedas(pedido.saldo, pedido.moneda, recibo.moneda, recibo.tipo_cambio);
	}

	function abrirImputacion() {
		let resto = recibo.disponible;
		const nuevos: Record<string, string> = {};
		for (const pedido of pedidos) {
			const saldo = saldoEnRecibo(pedido);
			if (saldo === null || resto <= 0) continue;
			const parte = Math.min(saldo, resto);
			nuevos[pedido.clave] = formatearDosDecimales(parte);
			resto = redondearPrecio(resto - parte);
		}
		importes = nuevos;
		imputando = true;
	}

	async function imputar() {
		if (guardando) return;
		guardando = true;
		try {
			await imputarRecibo({
				recibo_id: recibo.id,
				imputaciones: Object.entries(importes)
					.filter(([clave]) => clave.startsWith('p'))
					.map(([clave, valor]) => ({
						pedido_id: Number(clave.slice(1)),
						importe: parsearNumeroDecimal(valor) ?? 0
					}))
					.filter((imputacion) => imputacion.importe > 0),
				facturas: Object.entries(importes)
					.filter(([clave]) => clave.startsWith('f'))
					.map(([clave, valor]) => ({
						factura_id: Number(clave.slice(1)),
						importe: parsearNumeroDecimal(valor) ?? 0
					}))
					.filter((imputacion) => imputacion.importe > 0)
			});
			toast.success('Imputación registrada');
			imputando = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo imputar'));
		} finally {
			guardando = false;
		}
	}

	async function anular() {
		if (guardando) return;
		guardando = true;
		try {
			await anularRecibo({ recibo_id: recibo.id, motivo });
			toast.success('Recibo anulado');
			anulando = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo anular'));
		} finally {
			guardando = false;
		}
	}

	const etiquetaMedio = (medio: (typeof recibo.medios)[number]) =>
		medio.tipo === 'cheque' && medio.cheque?.electronico ? 'E-cheq' : ETIQUETA_MEDIO[medio.tipo];
	let asiento = $state<VerAsiento>();
</script>

<PageLayout>
	<EncabezadoDetalle
		class="print:hidden"
		titulo="{recibo.ajuste ? 'Ajuste de saldo' : 'Recibo'} {recibo.codigo}"
		volver={{ href: '/finanzas/cobranzas', etiqueta: 'Cobranzas' }}
		estado={recibo.anulado ? { nombre: 'Anulado', color: 'error' } : null}
	>
		{#snippet subtitulo()}
			<a class="link-hover" href={resolve(`finanzas/clientes/${recibo.contacto_id}`)}>
				{recibo.cliente}
			</a>
			· registrado por {recibo.usuario ?? '—'}
		{/snippet}
		{#snippet menu()}
			{#if !recibo.anulado}
				<li><button onclick={() => asiento?.abrir()}>Ver asiento</button></li>
			{/if}
			{#if !recibo.anulado}
				<Can modulo="finanzas" accion="delete">
					<li><button class="text-error" onclick={() => (anulando = true)}>Anular</button></li>
				</Can>
			{/if}
		{/snippet}
		{#snippet acciones()}
			{#if !recibo.anulado && recibo.disponible > 0 && pedidos.length}
				<Can modulo="finanzas" accion="edit">
					<button class="btn btn-primary btn-sm" onclick={abrirImputacion}>Imputar saldo</button>
				</Can>
			{/if}
			{#if !recibo.ajuste}
				<a
					class="btn btn-sm"
					href={resolve(`finanzas/cobranzas/${recibo.id}/pdf`)}
					target="_blank"
					rel="noopener"
				>
					<Icono nombre="imprimir" /> Ver PDF
				</a>
			{/if}
		{/snippet}
	</EncabezadoDetalle>
	<VerAsiento bind:this={asiento} libro="cobranzas" id={recibo.id} />

	{#if recibo.anulado}
		<div role="alert" class="alert alert-soft alert-error print:hidden">
			Anulado: {recibo.motivo_anulacion}
		</div>
	{/if}

	{#if recibo.ajuste && !recibo.anulado}
		<div role="status" class="alert alert-soft alert-info print:hidden">
			Baja de saldo sin cobro: no entró dinero a ninguna cuenta. Si fue un error, anulala y la deuda
			vuelve.
		</div>
	{/if}

	<article class="flex flex-col gap-6 seccion print:border-0 print:p-0">
		<div class="flex flex-wrap items-start justify-between gap-4 border-b border-base-300 pb-4">
			<div>
				<p class="text-lg font-semibold">{page.data.empresa?.razon_social ?? ''}</p>
				<p class="text-sm text-suave">{recibo.ajuste ? 'Ajuste de saldo' : 'Recibo de cobranza'}</p>
			</div>
			<dl class="text-right text-sm">
				<dt class="sr-only">Número</dt>
				<dd class="font-mono text-lg font-semibold">{recibo.codigo}</dd>
				<dt class="sr-only">Fecha</dt>
				<dd>{formatearFecha(recibo.fecha)}</dd>
				{#if recibo.comprobante_externo}
					<dd class="text-suave">Comprobante {recibo.comprobante_externo}</dd>
				{/if}
			</dl>
		</div>

		<dl class="datos">
			<div class="col-span-2">
				<dt>{recibo.ajuste ? 'Cliente' : 'Recibimos de'}</dt>
				<dd class="font-medium">{recibo.cliente}</dd>
			</div>
			{#if recibo.cuit}
				<div>
					<dt>CUIT</dt>
					<dd class="font-mono">{recibo.cuit}</dd>
				</div>
			{/if}
			<div>
				<dt>{recibo.ajuste ? 'Importe' : 'La suma de'}</dt>
				<dd class="font-semibold tabular-nums">{formatearMoneda(recibo.total, recibo.moneda)}</dd>
			</div>
			{#if recibo.tipo_cambio}
				<div>
					<dt>Tipo de cambio</dt>
					<dd class="tabular-nums">{formatearDosDecimales(recibo.tipo_cambio)}</dd>
				</div>
			{/if}
		</dl>

		<section class="flex flex-col gap-2">
			<h2 class="font-semibold">{recibo.ajuste ? 'Motivo' : 'Medios de cobro'}</h2>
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
						{#each recibo.medios as medio (medio.id)}
							<tr>
								<td class="whitespace-nowrap">{etiquetaMedio(medio)}</td>
								<td>
									{#if medio.tipo === 'cheque' && medio.cheque}
										<p>
											{medio.cheque.banco} N° <span class="font-mono">{medio.cheque.numero}</span>
											· cobro {formatearFecha(medio.cheque.fecha_pago)}
										</p>
										<p class="secundario flex items-center gap-2">
											{medio.cheque.librador ?? ''}
											<span class="print:hidden">
												<EstadoBadge class="badge-xs" estado={ESTADO_CHEQUE[medio.cheque.estado]} />
											</span>
										</p>
									{:else if medio.tipo === 'retencion'}
										{medio.impuesto ? ETIQUETA_IMPUESTO[medio.impuesto] : ''}
										{#if medio.certificado}· certificado {medio.certificado}{/if}
									{:else}
										{[medio.cuenta, medio.detalle].filter(Boolean).join(' · ')}
									{/if}
								</td>
								<td class="numero">{formatearMoneda(medio.importe, recibo.moneda)}</td>
							</tr>
						{/each}
					</tbody>
					<tfoot>
						<tr>
							<th colspan="2">Total</th>
							<th class="numero">{formatearMoneda(recibo.total, recibo.moneda)}</th>
						</tr>
					</tfoot>
				</table>
			</div>
		</section>

		<section class="flex flex-col gap-2">
			<h2 class="font-semibold">Aplicado a</h2>
			{#if recibo.facturas.length}
				<div class="overflow-x-auto rounded-box border border-base-300">
					<table class="table table-sm">
						<thead>
							<tr>
								<th>Comprobante</th>
								<th class="text-right">Importe</th>
							</tr>
						</thead>
						<tbody>
							{#each recibo.facturas as factura (factura.id)}
								<tr>
									<td>
										<a
											class="font-mono link-hover"
											href={resolve(`finanzas/facturas/${factura.factura_id}`)}
										>
											{factura.codigo}
										</a>
									</td>
									<td class="numero">
										{formatearMoneda(factura.credito ? -factura.importe : factura.importe, 'ARS')}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
			{#if recibo.imputaciones.length}
				<div class="overflow-x-auto rounded-box border border-base-300">
					<table class="table table-sm">
						<thead>
							<tr>
								<th>Pedido</th>
								<th class="text-right">Importe</th>
								<th class="text-right">Descontado del pedido</th>
							</tr>
						</thead>
						<tbody>
							{#each recibo.imputaciones as imputacion (imputacion.id)}
								<tr>
									<td>
										<a
											class="font-mono link-hover"
											href={resolve(`pedidos/${imputacion.pedido_id}`)}
										>
											{imputacion.pedido}
										</a>
									</td>
									<td class="numero">{formatearMoneda(imputacion.monto, recibo.moneda)}</td>
									<td class="numero text-suave">
										{formatearMoneda(imputacion.monto_aplicado, imputacion.moneda_pedido)}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{:else if !recibo.facturas.length}
				<p class="text-sm text-suave">No se imputó a ningún pedido ni factura.</p>
			{/if}
			{#if recibo.disponible > 0}
				<p class="text-sm">
					Queda a cuenta del cliente:
					<strong class="tabular-nums">{formatearMoneda(recibo.disponible, recibo.moneda)}</strong>
				</p>
			{/if}
		</section>

		{#if recibo.observaciones && !recibo.ajuste}
			<p class="text-sm whitespace-pre-line text-suave">{recibo.observaciones}</p>
		{/if}

		<div class="hidden pt-16 print:flex print:justify-end">
			<p class="w-64 border-t border-base-content/40 pt-1 text-center text-sm">
				Firma y aclaración
			</p>
		</div>
	</article>
</PageLayout>

<Modal
	bind:open={anulando}
	titulo="Anular recibo"
	descripcion="Se borran sus imputaciones y movimientos de caja o banco, y los cheques quedan anulados. El recibo queda visible como anulado."
	accion={{
		etiqueta: 'Anular recibo',
		onclick: anular,
		pendiente: guardando,
		peligro: true,
		deshabilitada: !motivo.trim()
	}}
>
	<FormFieldWrapper label="Motivo" id="anular-motivo" required>
		<input id="anular-motivo" class="input" maxlength="200" bind:value={motivo} />
	</FormFieldWrapper>
</Modal>

<Modal
	bind:open={imputando}
	titulo="Imputar saldo a cuenta"
	descripcion={`Disponible: ${formatearMoneda(recibo.disponible, recibo.moneda)}`}
	ancho="lg"
	accion={{
		etiqueta: 'Imputar',
		onclick: imputar,
		pendiente: guardando,
		deshabilitada: !totalImputar || totalImputar > recibo.disponible + 0.01
	}}
>
	<div class="overflow-x-auto rounded-box border border-base-300">
		<table class="table table-sm">
			<thead>
				<tr>
					<th>Pedido o factura</th>
					<th class="text-right">Saldo</th>
					<th class="w-40 text-right">Imputar</th>
				</tr>
			</thead>
			<tbody>
				{#each pedidos as pedido (pedido.clave)}
					<tr>
						<td>
							<p class="font-mono font-medium">{pedido.numero}</p>
							<p class="secundario">{formatearFecha(pedido.fecha)}</p>
						</td>
						<td class="numero">{formatearMoneda(pedido.saldo, pedido.moneda)}</td>
						<td>
							<input
								class="numero input w-full input-sm"
								inputmode="decimal"
								aria-label={`Imputar a ${pedido.numero}`}
								value={importes[pedido.clave] ?? ''}
								oninput={(event) => (importes[pedido.clave] = event.currentTarget.value)}
							/>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<p class="text-sm text-suave">
		Imputado {formatearMoneda(totalImputar, recibo.moneda)} de {formatearMoneda(
			recibo.disponible,
			recibo.moneda
		)}
	</p>
</Modal>
