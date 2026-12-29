<script lang="ts">
	import TarjetaDato from '#lib/ui/TarjetaDato.svelte';
	import { intentar } from '#lib/ui/acciones.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Can, Icono, PageLayout, Seccion, deRuta, EncabezadoDetalle } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import VincularPedidoDialog from '#lib/modulos/finanzas/componentes/VincularPedidoDialog.svelte';
	import {
		desvincularFacturaPedido,
		eliminarFactura,
		getFactura,
		reintentarFactura
	} from '#lib/modulos/finanzas/facturas.remote.ts';
	import {
		DOCUMENTOS_RECEPTOR,
		ESTADO_FACTURA,
		ETIQUETA_ALICUOTA,
		ETIQUETA_CONCEPTO,
		ETIQUETA_CONDICION_IVA_CLIENTE,
		ETIQUETA_CONDICION_VENTA,
		ETIQUETA_FACTURA,
		type ConceptoFactura
	} from '#lib/modulos/finanzas/tipos.ts';
	import VerAsiento from '#lib/modulos/finanzas/componentes/VerAsiento.svelte';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearDosDecimales, formatearMoneda } from '#lib/utils/precios.ts';

	const idRuta = deRuta('/(app)/finanzas/facturas/[id=entero]', ({ id }) => id);
	const id = $derived(idRuta());
	const factura = $derived(await getFactura(id));
	let reintentando = $state(false);
	let dialogoVinculo = $state<VincularPedidoDialog>();

	const vinculadaAMano = $derived(
		!!factura.pedido_id && factura.lineas.every((linea) => !linea.linea_pedido_id)
	);

	const etiquetaDocumento = $derived(
		factura.receptor_documento_tipo === DOCUMENTOS_RECEPTOR.CUIT
			? 'CUIT'
			: factura.receptor_documento_tipo === DOCUMENTOS_RECEPTOR.DNI
				? 'DNI'
				: 'Documento'
	);

	async function reintentar() {
		if (reintentando) return;
		await intentar(
			{ error: 'No se pudo reintentar', pendiente: (activo) => (reintentando = activo) },
			async () => {
				const resultado = await reintentarFactura(factura.id);
				if (resultado.estado === 'autorizada') toast.success('Autorizada · CAE obtenido');
				else toast.error(resultado.mensaje ?? 'ARCA no autorizó el comprobante');
			}
		);
	}

	async function desvincular() {
		await confirmarYEjecutar({
			titulo: 'Desvincular del pedido',
			accion: 'Desvincular',
			mensaje: `La factura vuelve a contar como una deuda aparte del pedido ${factura.pedido}.`,
			ejecutar: () => desvincularFacturaPedido(factura.id),
			exito: 'Factura desvinculada'
		});
	}

	async function eliminar() {
		let descartada = false;
		await confirmarYEjecutar({
			titulo: 'Descartar comprobante',
			accion: 'Descartar',
			mensaje:
				'Se borra del sistema. Si quedó sin confirmar, primero se consulta a ARCA: si lo había aprobado, queda autorizado y no se borra.',
			ejecutar: async () => {
				const resultado = await eliminarFactura(factura.id);
				descartada = resultado.descartada;
				if (descartada) toast.success('Comprobante descartado');
				else
					toast.warning(
						`No se descartó: ARCA ya lo había aprobado con el número ${resultado.numero} y quedó autorizado. Si no corresponde, anulalo con una nota de crédito.`,
						10_000
					);
			}
		});
		if (descartada) goto(resolve('finanzas/facturas'));
	}
	let asiento = $state<VerAsiento>();
</script>

<PageLayout>
	<EncabezadoDetalle
		titulo={factura.codigo}
		volver={{ href: '/finanzas/facturas', etiqueta: 'Facturas' }}
		estado={ESTADO_FACTURA[factura.estado]}
	>
		{#snippet subtitulo()}
			{ETIQUETA_FACTURA[factura.tipo]} a
			<a class="link-hover" href={resolve(`finanzas/clientes/${factura.contacto_id}`)}>
				{factura.receptor_razon_social}
			</a>
			{#if factura.pedido_id && factura.pedido}
				· pedido
				<a class="font-mono link-hover" href={resolve(`pedidos/${factura.pedido_id}`)}>
					{factura.pedido}
				</a>
			{/if}
		{/snippet}
		{#snippet insignias()}
			{#if factura.simulada}<span class="badge badge-warning">Simulada</span>{/if}
		{/snippet}
		{#snippet menu()}
			{#if factura.estado !== 'autorizada'}
				<Can modulo="finanzas" accion="create">
					<li>
						<a href={resolve(`finanzas/facturas/nueva?copiar=${factura.id}`)}>
							Corregir y emitir de nuevo
						</a>
					</li>
				</Can>
				<Can modulo="finanzas" accion="delete">
					<li><button class="text-error" onclick={eliminar}>Descartar</button></li>
				</Can>
			{:else}
				<li><button onclick={() => asiento?.abrir()}>Ver asiento</button></li>
				{#if factura.clase === 'factura'}
					<Can modulo="finanzas" accion="edit">
						{#if !factura.pedido_id}
							<li><button onclick={() => dialogoVinculo?.abrir()}>Vincular a pedido</button></li>
						{:else if vinculadaAMano}
							<li><button onclick={desvincular}>Desvincular del pedido</button></li>
						{/if}
					</Can>
					<Can modulo="finanzas" accion="create">
						<li>
							<a href={resolve(`finanzas/facturas/nueva?asociada=${factura.id}&clase=debito`)}>
								Nota de débito
							</a>
						</li>
						{#if factura.acreditable > 0.009}
							<li>
								<a href={resolve(`finanzas/facturas/nueva?asociada=${factura.id}&clase=credito`)}>
									Nota de crédito
								</a>
							</li>
						{/if}
					</Can>
				{/if}
				<li>
					<a href={resolve(`finanzas/facturas/${factura.id}/pdf?descargar`)}>
						<Icono nombre="archivo" /> Descargar
					</a>
				</li>
			{/if}
		{/snippet}
		{#snippet acciones()}
			{#if factura.estado !== 'autorizada'}
				<Can modulo="finanzas" accion="create">
					<button class="btn btn-primary btn-sm" disabled={reintentando} onclick={reintentar}>
						{#if reintentando}
							<span class="loading loading-sm loading-spinner"></span>
						{/if}
						Reintentar en ARCA
					</button>
				</Can>
			{:else}
				<a
					class="btn btn-primary btn-sm"
					href={resolve(`finanzas/facturas/${factura.id}/pdf`)}
					target="_blank"
					rel="noopener"
				>
					<Icono nombre="imprimir" /> Ver PDF
				</a>
			{/if}
		{/snippet}
	</EncabezadoDetalle>
	<VerAsiento bind:this={asiento} libro="ventas" id={factura.id} />

	{#if factura.estado !== 'autorizada' && factura.mensaje_arca}
		<div
			role="alert"
			class={['alert', factura.estado === 'rechazada' ? 'alert-error' : 'alert-warning']}
		>
			<Icono nombre="alerta" />
			<div>
				<p class="font-medium">
					{factura.estado === 'rechazada' ? 'ARCA rechazó el comprobante' : 'Sin respuesta de ARCA'}
				</p>
				<p class="text-sm">{factura.mensaje_arca}</p>
			</div>
		</div>
	{:else if factura.simulada}
		<div role="alert" class="alert alert-warning">
			<Icono nombre="alerta" />
			<span>Comprobante de prueba: el CAE es ficticio y no se envió a ARCA.</span>
		</div>
	{/if}

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<TarjetaDato etiqueta="Total" valor={formatearMoneda(factura.total, 'ARS')} />
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Fecha</span>
			<span class="text-lg font-semibold">{formatearFecha(factura.fecha)}</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">CAE</span>
			<span class="font-mono text-lg font-semibold">{factura.cae ?? '—'}</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Vencimiento del CAE</span>
			<span class="text-lg font-semibold">
				{factura.cae_vencimiento ? formatearFecha(factura.cae_vencimiento) : '—'}
			</span>
		</article>
	</section>

	<div class="grid items-start gap-pagina xl:grid-cols-[2fr_1fr]">
		<Seccion titulo="Detalle">
			<div class="-mx-4 overflow-x-auto sm:-mx-5">
				<table class="table table-sm">
					<thead>
						<tr>
							<th>Descripción</th>
							<th class="text-right">Cant.</th>
							<th class="text-right">Precio {factura.precios_con_iva ? 'c/IVA' : 'neto'}</th>
							<th>Alícuota</th>
							<th class="text-right">Importe</th>
						</tr>
					</thead>
					<tbody>
						{#each factura.lineas as linea (linea.id)}
							<tr>
								<td>{linea.descripcion}</td>
								<td class="numero">{linea.cantidad}</td>
								<td class="numero">{formatearDosDecimales(linea.precio_unitario)}</td>
								<td class="text-sm text-suave">{ETIQUETA_ALICUOTA[linea.alicuota]}</td>
								<td class="numero">{formatearMoneda(linea.importe, 'ARS')}</td>
							</tr>
						{/each}
					</tbody>
					<tfoot>
						<tr>
							<td colspan="4">Neto gravado</td>
							<td class="numero">{formatearMoneda(factura.neto_gravado, 'ARS')}</td>
						</tr>
						{#each factura.alicuotas.filter((a) => a.iva > 0) as alicuota (alicuota.alicuota)}
							<tr>
								<td colspan="4">{ETIQUETA_ALICUOTA[alicuota.alicuota]}</td>
								<td class="numero">{formatearMoneda(alicuota.iva, 'ARS')}</td>
							</tr>
						{/each}
						{#if factura.no_gravado}
							<tr>
								<td colspan="4">No gravado</td>
								<td class="numero">{formatearMoneda(factura.no_gravado, 'ARS')}</td>
							</tr>
						{/if}
						{#if factura.exento}
							<tr>
								<td colspan="4">Exento</td>
								<td class="numero">{formatearMoneda(factura.exento, 'ARS')}</td>
							</tr>
						{/if}
						<tr class="text-base">
							<th colspan="4">Total</th>
							<th class="numero">{formatearMoneda(factura.total, 'ARS')}</th>
						</tr>
					</tfoot>
				</table>
			</div>
			{#if factura.observaciones}
				<p class="mt-3 text-sm text-suave">{factura.observaciones}</p>
			{/if}
		</Seccion>

		<div class="flex flex-col gap-pagina">
			<Seccion titulo="Receptor">
				<dl class="datos">
					<div class="col-span-2">
						<dt>Razón social</dt>
						<dd>{factura.receptor_razon_social}</dd>
					</div>
					<div>
						<dt>{etiquetaDocumento}</dt>
						<dd class="font-mono">
							{factura.receptor_documento === '0'
								? 'Sin identificar'
								: factura.documento_formateado}
						</dd>
					</div>
					<div>
						<dt>Condición IVA</dt>
						<dd>{ETIQUETA_CONDICION_IVA_CLIENTE[factura.receptor_condicion_iva]}</dd>
					</div>
					{#if factura.receptor_domicilio}
						<div class="col-span-2">
							<dt>Domicilio</dt>
							<dd>{factura.receptor_domicilio}</dd>
						</div>
					{/if}
					<div>
						<dt>Concepto</dt>
						<dd>{ETIQUETA_CONCEPTO[factura.concepto as ConceptoFactura]}</dd>
					</div>
					<div>
						<dt>Condición de venta</dt>
						<dd>{ETIQUETA_CONDICION_VENTA[factura.condicion_venta]}</dd>
					</div>
					{#if factura.cotizacion_usd}
						<div>
							<dt>Dólar usado</dt>
							<dd>{formatearDosDecimales(factura.cotizacion_usd)}</dd>
						</div>
					{/if}
					{#if factura.usuario}
						<div>
							<dt>Emitida por</dt>
							<dd>{factura.usuario}</dd>
						</div>
					{/if}
				</dl>
			</Seccion>

			{#if factura.asociada || factura.notas.length}
				<Seccion titulo="Comprobantes relacionados">
					<ul class="list -mx-4 sm:-mx-5">
						{#if factura.asociada}
							<li class="list-row items-center">
								<a
									class="font-mono link-hover"
									href={resolve(`finanzas/facturas/${factura.asociada.id}`)}
								>
									{factura.asociada.codigo}
								</a>
								<span class="text-sm text-suave">Factura original</span>
								<span class="numero">{formatearMoneda(factura.asociada.total, 'ARS')}</span>
							</li>
						{/if}
						{#each factura.notas as nota (nota.id)}
							<li class="list-row items-center">
								<a class="font-mono link-hover" href={resolve(`finanzas/facturas/${nota.id}`)}>
									{nota.codigo}
								</a>
								<span class="text-sm text-suave">{formatearFecha(nota.fecha)}</span>
								<span class={['numero', nota.estado !== 'autorizada' && 'opacity-50']}>
									{formatearMoneda(nota.total, 'ARS')}
								</span>
							</li>
						{/each}
					</ul>
				</Seccion>
			{/if}
		</div>
	</div>
</PageLayout>

<VincularPedidoDialog bind:this={dialogoVinculo} facturaId={factura.id} />
