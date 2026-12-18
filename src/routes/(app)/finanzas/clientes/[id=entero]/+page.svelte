<script lang="ts">
	import EditarContacto from '#lib/modulos/contactos/componentes/EditarContacto.svelte';
	import { resolve } from '$app/paths';
	import { Can, EstadoBadge, Icono, PageLayout, Seccion, Table, deRuta } from '#lib/ui/index.ts';
	import BajaSaldoDialog from '#lib/modulos/finanzas/componentes/BajaSaldoDialog.svelte';
	import { getCuentaCorriente } from '#lib/modulos/finanzas/cobranzas.remote.ts';
	import { getFacturasCliente } from '#lib/modulos/finanzas/facturas.remote.ts';
	import { ESTADO_CHEQUE, ESTADO_FACTURA, claseFactura } from '#lib/modulos/finanzas/tipos.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import type { Moneda } from '#lib/utils/moneda.ts';
	import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';

	const idRuta = deRuta('/(app)/finanzas/clientes/[id=entero]', ({ id }) => id);
	const id = $derived(idRuta());
	const [cuenta, facturas] = $derived(
		await Promise.all([getCuentaCorriente(id), getFacturasCliente(id)])
	);

	let dialogoBaja = $state<BajaSaldoDialog>();

	const suma = (filas: { moneda: Moneda; valor: number }[], moneda: Moneda) =>
		redondearPrecio(filas.filter((f) => f.moneda === moneda).reduce((s, f) => s + f.valor, 0));

	const deuda = $derived([
		...cuenta.pendientes.map((p) => ({ moneda: p.moneda, valor: p.saldo })),
		...cuenta.facturas.map((f) => ({ moneda: 'ARS' as const, valor: f.saldo }))
	]);
	const rechazados = $derived(
		cuenta.cheques
			.filter((c) => c.estado === 'rechazado')
			.map((c) => ({ moneda: c.moneda, valor: c.importe }))
	);
	const aFavor = $derived([
		...cuenta.recibos.map((r) => ({ moneda: r.moneda, valor: r.disponible })),
		...cuenta.creditos.map((c) => ({ moneda: 'ARS' as const, valor: c.saldo }))
	]);
	const saldos = $derived(
		(['USD', 'ARS'] as const)
			.map((moneda) => ({
				moneda,
				deuda: suma([...deuda, ...rechazados], moneda),
				aFavor: suma(aFavor, moneda)
			}))
			.filter((s) => s.deuda || s.aFavor)
	);
</script>

<PageLayout>
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<a class="link text-sm text-suave link-hover" href={resolve('finanzas/clientes')}>
				← Cuentas corrientes
			</a>
			<h1 class="titulo-pagina">
				<EditarContacto {id}>{cuenta.cliente.razon_social}</EditarContacto>
			</h1>
			<p class="text-sm text-suave">
				{#if cuenta.cliente.cuit}CUIT <span class="font-mono">{cuenta.cliente.cuit}</span>{/if}
				{#if cuenta.cliente.telefono}· {cuenta.cliente.telefono}{/if}
				{#if cuenta.cliente.email}· {cuenta.cliente.email}{/if}
			</p>
		</div>
		<div class="flex gap-2">
			{#if cuenta.pendientes.length || cuenta.facturas.length}
				<Can modulo="finanzas" accion="delete">
					<button class="btn btn-ghost btn-sm" onclick={() => dialogoBaja?.abrir()}>
						Dar de baja saldo
					</button>
				</Can>
			{/if}
			<Can modulo="finanzas" accion="create">
				<a class="btn btn-primary btn-sm" href={resolve(`finanzas/cobranzas/nuevo?cliente=${id}`)}>
					<Icono nombre="mas_simple" /> Nuevo recibo
				</a>
			</Can>
		</div>
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		{#each saldos as saldo (saldo.moneda)}
			<article class="flex flex-col gap-1 seccion">
				<span class="text-sm text-suave">
					Saldo en {saldo.moneda === 'USD' ? 'dólares' : 'pesos'}
				</span>
				<span
					class={[
						'text-2xl font-semibold tabular-nums',
						saldo.deuda - saldo.aFavor < 0 && 'text-success'
					]}
				>
					{formatearMoneda(saldo.deuda - saldo.aFavor, saldo.moneda)}
				</span>
				<span class="text-xs text-suave">
					Debe {formatearMoneda(saldo.deuda, saldo.moneda)}
					{#if saldo.aFavor}· a favor {formatearMoneda(saldo.aFavor, saldo.moneda)}{/if}
				</span>
			</article>
		{:else}
			<article class="col-span-2 flex flex-col gap-1 seccion">
				<span class="text-sm text-suave">Saldo</span>
				<span class="text-2xl font-semibold">Al día</span>
			</article>
		{/each}
	</section>

	<Seccion titulo="Pedidos con saldo">
		<div class="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5">
			<Table data={cuenta.pendientes} emptyMessage="No hay pedidos con saldo">
				{#snippet header()}
					<th>Pedido</th>
					<th>Fecha</th>
					<th>Estado</th>
					<th class="text-right">Total</th>
					<th class="text-right">Pagado</th>
					<th class="text-right">Saldo</th>
				{/snippet}
				{#snippet row(pedido)}
					<td>
						<a class="enlace-fila font-mono" href={resolve(`pedidos/${pedido.id}`)}>
							{pedido.numero}
						</a>
					</td>
					<td class="text-suave">{formatearFecha(pedido.fecha)}</td>
					<td>
						<EstadoBadge class="badge-sm" estado={pedido.estado} />
					</td>
					<td class="numero">{formatearMoneda(pedido.total, pedido.moneda)}</td>
					<td class="numero text-suave">{formatearMoneda(pedido.pagado, pedido.moneda)}</td>
					<td class="numero font-medium">{formatearMoneda(pedido.saldo, pedido.moneda)}</td>
				{/snippet}
			</Table>
		</div>
	</Seccion>

	{#if cuenta.facturas.length || cuenta.creditos.length}
		<Seccion titulo="Facturas con saldo">
			<div class="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5">
				<Table
					data={[...cuenta.facturas, ...cuenta.creditos]}
					emptyMessage="Sin facturas con saldo"
				>
					{#snippet header()}
						<th>Comprobante</th>
						<th>Fecha</th>
						<th>Vencimiento</th>
						<th class="text-right">Total</th>
						<th class="text-right">Saldo</th>
					{/snippet}
					{#snippet row(factura)}
						<td>
							<a class="enlace-fila font-mono" href={resolve(`finanzas/facturas/${factura.id}`)}>
								{factura.codigo}
							</a>
						</td>
						<td class="text-suave">{formatearFecha(factura.fecha)}</td>
						<td class="text-suave">
							{factura.vencimiento ? formatearFecha(factura.vencimiento) : ''}
						</td>
						<td class="numero">{formatearMoneda(factura.total, 'ARS')}</td>
						<td class={['numero font-medium', factura.credito && 'text-success']}>
							{formatearMoneda(factura.credito ? -factura.saldo : factura.saldo, 'ARS')}
						</td>
					{/snippet}
				</Table>
			</div>
		</Seccion>
	{/if}

	<div class="grid items-start gap-pagina xl:grid-cols-2">
		<Seccion titulo="Recibos">
			<div class="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5">
				<Table data={cuenta.recibos} emptyMessage="Sin recibos">
					{#snippet header()}
						<th>Recibo</th>
						<th>Fecha</th>
						<th class="text-right">Total</th>
						<th class="text-right">A cuenta</th>
					{/snippet}
					{#snippet row(recibo)}
						<td>
							<a class="enlace-fila font-mono" href={resolve(`finanzas/cobranzas/${recibo.id}`)}>
								{recibo.codigo}
							</a>
							{#if recibo.ajuste}
								<span class="badge badge-soft badge-xs">Ajuste</span>
							{/if}
							{#if recibo.anulado}
								<span class="badge badge-soft badge-xs badge-error">Anulado</span>
							{/if}
						</td>
						<td class="text-suave">{formatearFecha(recibo.fecha)}</td>
						<td class={['numero', recibo.anulado && 'line-through opacity-50']}>
							{formatearMoneda(recibo.total, recibo.moneda)}
						</td>
						<td class="numero text-success">
							{recibo.disponible > 0 ? formatearMoneda(recibo.disponible, recibo.moneda) : ''}
						</td>
					{/snippet}
				</Table>
			</div>
		</Seccion>

		<Seccion titulo="Cheques del cliente">
			<div class="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5">
				<Table data={cuenta.cheques} emptyMessage="Sin cheques en cartera ni rechazados">
					{#snippet header()}
						<th>Cheque</th>
						<th>Cobro</th>
						<th class="text-right">Importe</th>
						<th>Estado</th>
					{/snippet}
					{#snippet row(cheque)}
						<td>
							{cheque.banco} · <span class="font-mono">{cheque.numero}</span>
							{#if cheque.electronico}<span class="badge badge-soft badge-xs badge-info">
									E-cheq
								</span>{/if}
						</td>
						<td class="text-suave">{formatearFecha(cheque.fecha_pago)}</td>
						<td class="numero">{formatearMoneda(cheque.importe, cheque.moneda)}</td>
						<td>
							<EstadoBadge class="badge-sm" estado={ESTADO_CHEQUE[cheque.estado]} />
						</td>
					{/snippet}
				</Table>
			</div>
		</Seccion>
	</div>

	<Seccion titulo="Facturas">
		{#snippet acciones()}
			<Can modulo="finanzas" accion="create">
				<a class="btn btn-sm" href={resolve(`finanzas/facturas/nueva?cliente=${id}`)}>+ Factura</a>
			</Can>
		{/snippet}
		<div class="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5">
			<Table data={facturas} emptyMessage="Sin facturas emitidas desde el sistema">
				{#snippet header()}
					<th>Comprobante</th>
					<th>Fecha</th>
					<th>Pedido</th>
					<th class="text-right">Total</th>
				{/snippet}
				{#snippet row(factura)}
					<td>
						<a class="enlace-fila font-mono" href={resolve(`finanzas/facturas/${factura.id}`)}>
							{factura.codigo}
						</a>
						{#if factura.estado !== 'autorizada'}
							<EstadoBadge class="badge-xs" estado={ESTADO_FACTURA[factura.estado]} />
						{:else if factura.acreditado > 0}
							<span class="badge badge-soft badge-xs">
								NC {formatearMoneda(factura.acreditado, 'ARS')}
							</span>
						{/if}
					</td>
					<td class="text-suave">{formatearFecha(factura.fecha)}</td>
					<td class="font-mono text-sm">{factura.pedido ?? ''}</td>
					<td class={['numero', factura.estado !== 'autorizada' && 'opacity-50']}>
						{formatearMoneda(
							claseFactura(factura.tipo) === 'credito' ? -factura.total : factura.total,
							'ARS'
						)}
					</td>
				{/snippet}
			</Table>
		</div>
	</Seccion>
</PageLayout>

<BajaSaldoDialog
	bind:this={dialogoBaja}
	contactoId={id}
	pedidos={cuenta.pendientes}
	facturas={cuenta.facturas}
/>
