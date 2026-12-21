<script lang="ts">
	import { resolve } from '$app/paths';
	import { Can, Historial, PageLayout, Seccion, deRuta } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { anularComprobante, getComprobante } from '#lib/modulos/finanzas/compras.remote.ts';
	import {
		ETIQUETA_CATEGORIA,
		ETIQUETA_COMPROBANTE,
		esNotaCredito
	} from '#lib/modulos/finanzas/tipos.ts';
	import VerAsiento from '#lib/modulos/finanzas/componentes/VerAsiento.svelte';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearDosDecimales, formatearMoneda } from '#lib/utils/precios.ts';

	const idRuta = deRuta('/(app)/finanzas/compras/[id=entero]', ({ id }) => id);
	const id = $derived(idRuta());
	const comprobante = $derived(await getComprobante(id));

	const lineas = $derived(
		[
			['Neto gravado', comprobante.neto_gravado],
			['IVA 21%', comprobante.iva_21],
			['IVA 10,5%', comprobante.iva_105],
			['IVA 27%', comprobante.iva_27],
			['No gravado', comprobante.no_gravado],
			['Exento', comprobante.exento],
			['Percepción IVA', comprobante.percepcion_iva],
			['Percepción IIBB', comprobante.percepcion_iibb],
			['Otros impuestos', comprobante.otros_impuestos]
		].filter(([, valor]) => Number(valor) > 0) as [string, number][]
	);

	function anular() {
		confirmarYEjecutar({
			titulo: 'Anular comprobante',
			accion: 'Anular',
			mensaje:
				'El comprobante deja de figurar en la deuda con el proveedor. Queda visible como anulado.',
			ejecutar: () => anularComprobante(comprobante.id),
			exito: 'Comprobante anulado'
		});
	}
</script>

<PageLayout>
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<a class="link text-sm text-suave link-hover" href={resolve('finanzas/compras')}>← Compras</a>
			<h1 class="titulo-pagina flex items-center gap-2">
				<span class="font-mono">{comprobante.codigo}</span>
				{#if comprobante.anulado}<span class="badge badge-error">Anulado</span>{/if}
			</h1>
			<p class="text-sm text-suave">
				{ETIQUETA_COMPROBANTE[comprobante.tipo]} de
				<a class="link-hover" href={resolve(`finanzas/proveedores/${comprobante.proveedor_id}`)}>
					{comprobante.proveedor}
				</a>
				{#if comprobante.cuit}
					· CUIT {comprobante.cuit}
				{/if}
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if !comprobante.anulado}
				<VerAsiento libro="compras" id={comprobante.id} />
				<Can modulo="finanzas" accion="edit">
					<a class="btn btn-sm" href={resolve(`finanzas/compras/${comprobante.id}/editar`)}>
						Editar
					</a>
				</Can>
			{/if}
			{#if !comprobante.anulado && !comprobante.pagos.some((p) => !p.anulado)}
				<Can modulo="finanzas" accion="delete">
					<button class="btn btn-ghost text-error btn-sm" onclick={anular}>Anular</button>
				</Can>
			{/if}
			{#if !comprobante.anulado && comprobante.saldo > 0.009 && !esNotaCredito(comprobante.tipo)}
				<Can modulo="finanzas" accion="create">
					<a
						class="btn btn-primary btn-sm"
						href={resolve(
							`finanzas/pagos/nueva?proveedor=${comprobante.proveedor_id}&comprobante=${comprobante.id}`
						)}
					>
						Pagar
					</a>
				</Can>
			{/if}
		</div>
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Total</span>
			<span class="text-2xl font-semibold tabular-nums">
				{formatearMoneda(comprobante.total, comprobante.moneda)}
			</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Saldo</span>
			<span class="text-2xl font-semibold tabular-nums">
				{formatearMoneda(comprobante.anulado ? 0 : comprobante.saldo, comprobante.moneda)}
			</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Fecha</span>
			<span class="text-lg font-semibold">{formatearFecha(comprobante.fecha)}</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Vencimiento</span>
			<span class="text-lg font-semibold">
				{comprobante.fecha_vencimiento ? formatearFecha(comprobante.fecha_vencimiento) : '—'}
			</span>
		</article>
	</section>

	<div class="grid items-start gap-pagina xl:grid-cols-2">
		<Seccion titulo="Detalle">
			<dl class="datos mb-4">
				<div>
					<dt>Categoría</dt>
					<dd>{ETIQUETA_CATEGORIA[comprobante.categoria]}</dd>
				</div>
				{#if comprobante.imputaciones.length}
					<div class="col-span-2">
						<dt>{comprobante.imputaciones.length > 1 ? 'Cuentas contables' : 'Cuenta contable'}</dt>
						{#each comprobante.imputaciones as cuenta (cuenta.cuenta_id)}
							<dd>
								{cuenta.nombre}
								<span class="font-mono text-xs text-suave">{cuenta.codigo}</span>
								{#if comprobante.imputaciones.length > 1}
									· {formatearMoneda(cuenta.importe, comprobante.moneda)}
								{/if}
							</dd>
						{/each}
					</div>
				{/if}
				{#if comprobante.regimen_ganancias}
					<div>
						<dt>Régimen Ganancias</dt>
						<dd>{comprobante.regimen_ganancias}</dd>
					</div>
				{/if}
				{#if comprobante.tipo_cambio}
					<div>
						<dt>Tipo de cambio</dt>
						<dd>{formatearDosDecimales(comprobante.tipo_cambio)}</dd>
					</div>
				{/if}
				{#if comprobante.descripcion}
					<div class="col-span-2">
						<dt>Descripción</dt>
						<dd>{comprobante.descripcion}</dd>
					</div>
				{/if}
			</dl>
			<table class="table table-sm">
				<tbody>
					{#each lineas as [etiqueta, valor] (etiqueta)}
						<tr>
							<td>{etiqueta}</td>
							<td class="numero">{formatearMoneda(valor, comprobante.moneda)}</td>
						</tr>
					{/each}
				</tbody>
				<tfoot>
					<tr>
						<th>Total</th>
						<th class="numero">{formatearMoneda(comprobante.total, comprobante.moneda)}</th>
					</tr>
				</tfoot>
			</table>
		</Seccion>

		<Seccion titulo={esNotaCredito(comprobante.tipo) ? 'Aplicada en' : 'Pagos'}>
			{#if comprobante.saldo_inicial}
				<p class="mb-2 flex justify-between text-sm">
					<span class="text-suave">
						Saldo inicial de Manager{comprobante.pagado_previo > 0 ? ', ya pagado allá' : ''}
					</span>
					{#if comprobante.pagado_previo > 0}
						<span class="numero">
							{formatearMoneda(comprobante.pagado_previo, comprobante.moneda)}
						</span>
					{/if}
				</p>
			{/if}
			{#if comprobante.pagos.length}
				<ul class="list -mx-4 sm:-mx-5">
					{#each comprobante.pagos as pago (pago.id)}
						<li class="list-row items-center">
							<a class="font-mono link-hover" href={resolve(`finanzas/pagos/${pago.id}`)}>
								{pago.codigo}
							</a>
							<span class="text-sm text-suave">{formatearFecha(pago.fecha)}</span>
							<span class={['numero', pago.anulado && 'line-through opacity-50']}>
								{formatearMoneda(pago.importe, comprobante.moneda)}
							</span>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-sm text-suave">Sin pagos todavía.</p>
			{/if}
		</Seccion>
	</div>

	{#if comprobante.historial.length}
		<Seccion titulo="Cambios">
			<Historial eventos={comprobante.historial} />
		</Seccion>
	{/if}
</PageLayout>
