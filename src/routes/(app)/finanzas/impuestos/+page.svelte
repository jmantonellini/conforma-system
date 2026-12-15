<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		Icono,
		MenuDesplegable,
		PageLayout,
		Seccion,
		Table,
		filtrar,
		parametro,
		deRuta
	} from '#lib/ui/index.ts';
	import { getImpuestos } from '#lib/modulos/finanzas/impuestos.remote.ts';
	import {
		ETIQUETA_COMPROBANTE,
		ETIQUETA_IMPUESTO,
		claseFactura,
		formatearCertificado,
		formatearComprobante,
		formatearFactura,
		formatearOrdenPago,
		formatearRecibo
	} from '#lib/modulos/finanzas/tipos.ts';
	import { fechaInput, formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const VISTAS = [
		{ valor: 'ventas', etiqueta: 'IVA Ventas' },
		{ valor: 'compras', etiqueta: 'IVA Compras' },
		{ valor: 'practicadas', etiqueta: 'Retenciones practicadas' },
		{ valor: 'sufridas', etiqueta: 'Retenciones sufridas' }
	] as const;

	const ARCHIVOS = [
		{ archivo: 'ventas-comprobantes', etiqueta: 'Ventas · comprobantes' },
		{ archivo: 'ventas-alicuotas', etiqueta: 'Ventas · alícuotas' },
		{ archivo: 'compras-comprobantes', etiqueta: 'Compras · comprobantes' },
		{ archivo: 'compras-alicuotas', etiqueta: 'Compras · alícuotas' }
	] as const;

	const periodoRuta = deRuta('/(app)/finanzas/impuestos', () =>
		parametro('periodo', fechaInput().slice(0, 7))
	);
	const periodo = $derived(periodoRuta());
	const vista = $derived(parametro('vista', 'ventas'));
	const datos = $derived(await getImpuestos(periodo));
	const p = $derived(datos.posicion);

	const nombreMes = $derived.by(() => {
		const texto = new Date(`${periodo}-15T12:00:00-03:00`).toLocaleDateString('es-AR', {
			month: 'long',
			year: 'numeric'
		});
		return texto.charAt(0).toUpperCase() + texto.slice(1);
	});

	function mover(meses: number) {
		const [anio, mes] = periodo.split('-').map(Number);
		const fecha = new Date(Date.UTC(anio, mes - 1 + meses, 1));
		filtrar({ periodo: fecha.toISOString().slice(0, 7) });
	}

	const signoVenta = (tipo: Parameters<typeof claseFactura>[0]) =>
		claseFactura(tipo) === 'credito' ? -1 : 1;
	const moneda = (valor: number) => (valor ? formatearMoneda(valor, 'ARS') : '');
</script>

<PageLayout>
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="titulo-pagina">Impuestos</h1>
			<p class="text-sm text-suave">
				Libros de IVA, retenciones y percepciones del mes para el estudio contable
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<div class="join">
				<button class="btn join-item btn-sm" aria-label="Mes anterior" onclick={() => mover(-1)}>
					<Icono nombre="izquierda" />
				</button>
				<span class="btn pointer-events-none join-item w-40 btn-sm">{nombreMes}</span>
				<button class="btn join-item btn-sm" aria-label="Mes siguiente" onclick={() => mover(1)}>
					<Icono nombre="derecha" />
				</button>
			</div>
			<a
				class="btn btn-sm"
				href={resolve(`finanzas/impuestos/${periodo}/excel`)}
				data-sveltekit-reload
			>
				Excel
			</a>
			<MenuDesplegable class="btn btn-primary btn-sm" alFinal>
				{#snippet etiqueta()}Archivos para ARCA{/snippet}
				<li class="menu-title">Libro IVA Digital</li>
				{#each ARCHIVOS as { archivo, etiqueta } (archivo)}
					<li>
						<a href={resolve(`finanzas/impuestos/${periodo}/${archivo}`)} data-sveltekit-reload>
							{etiqueta}
						</a>
					</li>
				{/each}
				<li class="menu-title">Ganancias</li>
				<li>
					<a href={resolve(`finanzas/impuestos/${periodo}/sicore`)} data-sveltekit-reload>
						SICORE · retenciones practicadas
					</a>
				</li>
			</MenuDesplegable>
		</div>
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Débito fiscal</span>
			<span class="text-2xl font-semibold tabular-nums">{formatearMoneda(p.debito, 'ARS')}</span>
			<span class="text-xs text-suave">
				Ventas netas {formatearMoneda(p.ventas_neto, 'ARS')}
			</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Crédito fiscal</span>
			<span class="text-2xl font-semibold tabular-nums">{formatearMoneda(p.credito, 'ARS')}</span>
			<span class="text-xs text-suave">
				Compras netas {formatearMoneda(p.compras_neto, 'ARS')}
			</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Percepciones y retenciones de IVA</span>
			<span class="text-2xl font-semibold tabular-nums">
				{formatearMoneda(p.percepciones + p.retenciones, 'ARS')}
			</span>
			<span class="text-xs text-suave">
				Percepciones {formatearMoneda(p.percepciones, 'ARS')} · retenciones {formatearMoneda(
					p.retenciones,
					'ARS'
				)}
			</span>
		</article>
		<article class={['flex flex-col gap-1 seccion', p.saldo < 0 && 'border-success/40']}>
			<span class="text-sm text-suave">
				{p.saldo >= 0 ? 'IVA a pagar' : 'Saldo a favor'}
			</span>
			<span class={['text-2xl font-semibold tabular-nums', p.saldo < 0 && 'text-success']}>
				{formatearMoneda(Math.abs(p.saldo), 'ARS')}
			</span>
			<span class="text-xs text-suave"> Estimado, sin saldos de meses anteriores </span>
		</article>
	</section>

	<div role="alert" class="alert alert-soft text-sm">
		<Icono nombre="alerta" />
		<span>
			Incluye solo lo cargado en el sistema: las facturas emitidas acá y las compras, recibos y
			órdenes de pago registradas. Lo que todavía se factura desde Manager (punto de venta 4) no
			está en estos libros.
		</span>
	</div>

	<Seccion>
		<div role="tablist" class="tabs-border tabs tabs-sm">
			{#each VISTAS as opcion (opcion.valor)}
				<button
					role="tab"
					class={['tab', vista === opcion.valor && 'tab-active']}
					onclick={() => filtrar({ vista: opcion.valor === 'ventas' ? null : opcion.valor })}
				>
					{opcion.etiqueta}
					<span class="ms-1.5 badge badge-ghost badge-sm">
						{opcion.valor === 'ventas'
							? datos.ventas.length
							: opcion.valor === 'compras'
								? datos.compras.length
								: opcion.valor === 'practicadas'
									? datos.practicadas.length
									: datos.sufridas.length}
					</span>
				</button>
			{/each}
		</div>

		{#if vista === 'compras'}
			<Table data={datos.compras} emptyMessage="No hay compras registradas en el mes">
				{#snippet header()}
					<th>Fecha</th>
					<th>Comprobante</th>
					<th>Proveedor</th>
					<th class="text-right">Neto gravado</th>
					<th class="text-right">Crédito fiscal</th>
					<th class="hidden text-right xl:table-cell">Percepciones</th>
					<th class="text-right">Total</th>
				{/snippet}
				{#snippet row(c)}
					<td class="whitespace-nowrap">{formatearFecha(c.fecha)}</td>
					<td class="whitespace-nowrap">
						<a class="enlace-fila font-mono" href={resolve(`finanzas/compras/${c.id}`)}>
							{formatearComprobante(c.tipo, c.punto_venta, c.numero)}
						</a>
						<p class="secundario">{ETIQUETA_COMPROBANTE[c.tipo]}</p>
					</td>
					<td>
						{c.nombre}
						<p class="secundario font-mono">{c.cuit}</p>
					</td>
					<td class="numero">
						{#if c.moneda === 'USD'}{formatearMoneda(c.signo * c.neto_gravado, 'USD')}
						{:else}{moneda(c.signo * c.neto_gravado)}{/if}
					</td>
					<td class="numero">{moneda(c.signo * c.credito)}</td>
					<td class="numero hidden xl:table-cell">
						{moneda(c.signo * (c.percepcion_iva + c.percepcion_iibb))}
					</td>
					<td class="numero font-medium">
						{formatearMoneda(c.signo * c.total, c.moneda === 'USD' ? 'USD' : 'ARS')}
					</td>
				{/snippet}
				{#snippet footer()}
					<td colspan="3">Total del mes</td>
					<td class="numero">{formatearMoneda(p.compras_neto, 'ARS')}</td>
					<td class="numero">{formatearMoneda(p.credito, 'ARS')}</td>
					<td class="numero hidden xl:table-cell">
						{formatearMoneda(p.percepciones + p.percepciones_iibb, 'ARS')}
					</td>
					<td></td>
				{/snippet}
			</Table>
		{:else if vista === 'practicadas'}
			<Table data={datos.practicadas} emptyMessage="No se hicieron retenciones en el mes">
				{#snippet header()}
					<th>Fecha</th>
					<th>Orden de pago</th>
					<th>Proveedor</th>
					<th>Régimen</th>
					<th class="text-right">Base</th>
					<th class="text-right">Retención</th>
				{/snippet}
				{#snippet row(r)}
					<td class="whitespace-nowrap">{formatearFecha(r.fecha)}</td>
					<td class="whitespace-nowrap">
						<a class="enlace-fila font-mono" href={resolve(`finanzas/pagos/${r.orden_pago_id}`)}>
							{formatearOrdenPago(r.orden_pago)}
						</a>
						{#if r.certificado}
							<p class="secundario font-mono">{formatearCertificado(r.certificado)}</p>
						{/if}
					</td>
					<td>
						{r.proveedor}
						<p class="secundario font-mono">{r.cuit}</p>
					</td>
					<td class="font-mono">{r.regimen}</td>
					<td class="numero">{formatearMoneda(r.base, 'ARS')}</td>
					<td class="numero font-medium">{formatearMoneda(r.importe, 'ARS')}</td>
				{/snippet}
				{#snippet footer()}
					<td colspan="5">Total a depositar</td>
					<td class="numero">{formatearMoneda(p.retenido_ganancias, 'ARS')}</td>
				{/snippet}
			</Table>
		{:else if vista === 'sufridas'}
			<Table data={datos.sufridas} emptyMessage="No hay retenciones sufridas en el mes">
				{#snippet header()}
					<th>Fecha</th>
					<th>Recibo</th>
					<th>Agente de retención</th>
					<th>Impuesto</th>
					<th>Certificado</th>
					<th class="text-right">Importe</th>
				{/snippet}
				{#snippet row(r)}
					<td class="whitespace-nowrap">{formatearFecha(r.fecha)}</td>
					<td>
						<a class="enlace-fila font-mono" href={resolve(`finanzas/cobranzas/${r.recibo_id}`)}>
							{formatearRecibo(r.recibo)}
						</a>
					</td>
					<td>
						{r.agente}
						{#if r.cuit}<p class="secundario font-mono">{r.cuit}</p>{/if}
					</td>
					<td>{r.impuesto ? ETIQUETA_IMPUESTO[r.impuesto] : ''}</td>
					<td class="font-mono">{r.certificado ?? ''}</td>
					<td class="numero font-medium">{formatearMoneda(r.importe, 'ARS')}</td>
				{/snippet}
			</Table>
		{:else}
			<Table data={datos.ventas} emptyMessage="No hay comprobantes emitidos en el mes">
				{#snippet header()}
					<th>Fecha</th>
					<th>Comprobante</th>
					<th>Cliente</th>
					<th class="text-right">Neto gravado</th>
					<th class="text-right">IVA</th>
					<th class="text-right">Total</th>
				{/snippet}
				{#snippet row(v)}
					{@const s = signoVenta(v.tipo)}
					<td class="whitespace-nowrap">{formatearFecha(v.fecha)}</td>
					<td class="whitespace-nowrap">
						<a class="enlace-fila font-mono" href={resolve(`finanzas/facturas/${v.id}`)}>
							{formatearFactura(v.tipo, v.punto_venta, v.numero)}
						</a>
						{#if v.simulada}<span class="badge badge-soft badge-sm badge-warning">
								Simulada
							</span>{/if}
					</td>
					<td>
						{v.nombre}
						<p class="secundario font-mono">{v.documento}</p>
					</td>
					<td class="numero">{formatearMoneda(s * v.neto, 'ARS')}</td>
					<td class="numero">{formatearMoneda(s * v.iva, 'ARS')}</td>
					<td class="numero font-medium">{formatearMoneda(s * v.total, 'ARS')}</td>
				{/snippet}
				{#snippet footer()}
					<td colspan="3">Total del mes</td>
					<td class="numero">{formatearMoneda(p.ventas_neto, 'ARS')}</td>
					<td class="numero">{formatearMoneda(p.debito, 'ARS')}</td>
					<td></td>
				{/snippet}
			</Table>
		{/if}
	</Seccion>
</PageLayout>
